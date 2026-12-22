"""Versioned private installations shared by disposable sessions, never the other way round."""
import base64
import hmac
import json
import re
import time

import modal

LIFETIME = 30 * 86400
REFRESH_BEFORE = 10 * 86400
BUILD_LIMIT = 270
RETRYABLE = {"Studio setup ended before installation", "Incomplete installation",
             "Timed out", "TimeoutExpired", "HTTP Error"}
CACHE = "rayro-studio-releases"


def acceptable(row, base_id, version, now, extend=False):
    if not isinstance(row, dict):
        return False
    return (row.get("base") == base_id and row.get("version") == version
            and isinstance(row.get("files"), int) and row["files"] >= 1000
            and re.fullmatch("im-[A-Za-z0-9]+", str(row.get("image", ""))) is not None
            and isinstance(row.get("expires"), int) and
            row["expires"] > now + (REFRESH_BEFORE if extend else 3600))


# Modal Dict entries can disappear after seven days of inactivity, before
# the blank installation expires. Hand the private coordinator a receipt
# for only those fixed fields. Nothing from a running session belongs here.
FIELDS = ("base", "version", "image", "expires", "files")
PURPOSE = b"rayro:verified-studio:v1/"


def receipt(row, key):
    metadata = {k: row[k] for k in FIELDS}
    body = json.dumps(metadata, separators=(",", ":"), sort_keys=True).encode()
    tag = hmac.digest(key, PURPOSE + body, "sha256")
    return base64.urlsafe_b64encode(tag + body).decode("ascii")


def recover(records, base_id, version, now, saved, key):
    """Prefer a current local installation and never extend its lifetime."""
    location = "installed:" + base_id
    row = records.get(location, {})
    if acceptable(row, base_id, version, now):
        return row
    if not isinstance(saved, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{80,638}={0,2}", saved):
        return {}
    try:
        raw = base64.b64decode(saved, altchars=b"-_", validate=True)
        tag, body = raw[:32], raw[32:]
        if not hmac.compare_digest(tag, hmac.digest(key, PURPOSE + body, "sha256")):
            return {}
        candidate = json.loads(body)
        if (not acceptable(candidate, base_id, version, now) or set(candidate) != set(FIELDS)
                or candidate["expires"] > now + LIFETIME):
            return {}
    except (ValueError, TypeError):
        return {}
    # A freshly completed parallel build always wins.
    if records.put(location, candidate, skip_if_exists=True):
        return candidate
    newest = records.get(location, {})
    return newest if acceptable(newest, base_id, version, now) else candidate


def compile_image(app, base_id, version):
    """Only invoked for a new release, a new runtime or an expiring private image."""
    box = modal.Sandbox.create(
        app=app, image=modal.Image.from_id(base_id),
        region="eu", cpu=(3, 3), memory=(4096, 4096), timeout=BUILD_LIMIT,
        include_oidc_identity_token=False)
    try:
        # Snapshot only after the installer, its virtual display and all Wine
        # processes have exited. This guest never sees a Rayro session.
        install = box.exec("/usr/sbin/runuser", "-u", "studio", "--", "/usr/bin/python3", "-u",
                           "/opt/atelier/bootstrap.py", version, timeout=215)
        for line in install.stdout:
            if line.strip() in {"Studio setup verified", "Release verified"}:
                print(line.strip(),flush=True)
        if install.wait() != 0:
            # Only a small set of non-sensitive compiler errors may escape.
            error = install.stderr.read()
            for known in ("Studio setup ended before installation", "Incomplete installation",
                          "New release during build", "Timed out", "TimeoutExpired",
                          "Roblox signature not verified", "HTTP Error"):
                if known in error:
                    raise RuntimeError(known)
            raise RuntimeError("Unable to verify the current Roblox release")
        metadata = json.loads(box.filesystem.read_bytes("/home/studio/release.json"))
        if metadata["version"] != version or metadata["checked"] < 1000:
            raise ValueError("Invalid Studio version")
        expires = int(time.time()) + LIFETIME
        result = box.snapshot_filesystem(timeout=80, ttl=LIFETIME)
        return {"base": base_id, "version": version, "image": result.object_id,
                "expires": expires, "files": metadata["checked"]}
    finally:
        box.terminate(wait=True)



def prepare(app, base_id, version, records):
    now = int(time.time())
    key = "installed:" + base_id
    row = records.get(key, None)
    if acceptable(row, base_id, version, now, extend=True):
        return row
    lock = "building:" + base_id + ":" + version
    active = records.get(lock, 0)
    if active and active + 2 * BUILD_LIMIT + 65 <= now:
        records.pop(lock, None)
    if not records.put(lock, now, skip_if_exists=True):
        return None
    try:
        # Publish only a complete image. A failed upgrade leaves the last
        # verified snapshot intact for rollback and diagnostics.
        try:
            row = compile_image(app, base_id, version)
        except RuntimeError as error:
            # Retry a transient installer or download failure in a fresh guest.
            # Never fall back to an unsigned, outdated or unchecked binary.
            if str(error) not in RETRYABLE:
                raise
            row = compile_image(app, base_id, version)
        if not acceptable(row, base_id, version, int(time.time())):
            raise ValueError("Invalid Studio snapshot")
        records.put(key, row)
        return row
    finally:
        if records.get(lock, 0) == now:
            records.pop(lock, None)


def first_install():
    from pack import base
    from bootstrap import current
    with modal.App("rayro-studio-build").run() as build:
        runtime = base()
        runtime.build(build)
        version = current()
        records = modal.Dict.from_name(CACHE, create_if_missing=True)
        record = prepare(build, runtime.object_id, version, records)
        if not record:
            raise RuntimeError("A new version is being prepared")
        print("Private Studio release verified", record["files"], flush=True)
        return runtime.object_id


if __name__ == "__main__":
    first_install()
