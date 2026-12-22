"""Deploy from remote/ with the Modal CLI. No long-lived Modal API key at runtime."""
import asyncio
import hashlib
import hmac
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

import modal

APP = "rayro-studio-control"
NAME = "rayro-studio-access"
root = Path(__file__).resolve().parent
app = modal.App(APP)
data = modal.Dict.from_name("rayro-studio-once", create_if_missing=True)
builds = modal.Dict.from_name("rayro-studio-releases", create_if_missing=True)
runtime = {"RAYRO_ORIGIN": os.environ.get("RAYRO_ORIGIN", ""),
           "RAYRO_LINUX_BASE": os.environ.get("RAYRO_LINUX_BASE", "")}
image = modal.Image.debian_slim(python_version="3.11")
for file in ("guest.py", "runtime.py", "transfer.py", "surface.py", "studio_view.py", "keyboard.xrm",
             "bootstrap.py", "release.py", "select.luau", "plugin.luau", "panel.luau", "atelier.rbxlx"):
    image = image.add_local_file(root / file, "/opt/studio/" + file)


def authorized(headers, body):
    timestamp = headers.get(b"x-rayro-time", b"")
    if len(timestamp) != 10 or not timestamp.isdigit() or abs(int(timestamp) - time.time()) > 90:
        return False
    expected = hmac.new(os.environ["RAYRO_SECRET"].encode(), timestamp + b"." + body, hashlib.sha256)
    return hmac.compare_digest(expected.hexdigest().encode(), headers.get(b"x-rayro-signature", b""))


def report(sid, phase, expires, allocated_at=None):
    status = {"phase": phase, "expires": expires}
    if allocated_at is not None:
        status["allocatedAt"] = allocated_at
    data.put("stage:" + sid, status)
    print("Studio:", phase, flush=True)
    return status


def closed(sid):
    return bool(data.get("closed:" + sid, False))


def installed(saved=None):
    from release import acceptable, recover
    from bootstrap import current
    base_id = os.environ["RAYRO_LINUX_BASE"]
    now = int(time.time())
    cache = builds.get("public-release", {})
    if cache.get("at", 0) + 60 > now:
        version = cache["version"]
    else:
        version = current()
        builds.put("public-release", {"at": now, "version": version})
    record = recover(builds, base_id, version, now, saved, os.environ["RAYRO_SECRET"].encode())
    if not acceptable(record, base_id, version, now, extend=True):
        # The clean builder receives NO file, transfer token or user account.
        # Avoid starting multiple builds for the same release.
        key = "refresh:" + base_id + ":" + version
        last = builds.get(key, 0)
        if last and last + 610 < now:
            builds.pop(key, None)
        if builds.put(key, now, skip_if_exists=True):
            rebuild.spawn(version)
    if acceptable(record, base_id, version, now):
        return record
    return None


@app.function(image=image, min_containers=0, max_containers=1, timeout=590,
              env=runtime, scaledown_window=8, memory=384, cpu=0.25)
def rebuild(version):
    sys.path.insert(0, "/opt/studio")
    from bootstrap import current
    from release import prepare
    if current() == version:
        prepare(app, os.environ["RAYRO_LINUX_BASE"], version, builds)


def shutdown(box):
    try:
        box.filesystem.write_bytes(b"", "/home/studio/drop/closed")
        for _ in range(10):
            if box.poll() is not None:
                break
            time.sleep(.15)
    except Exception:
        pass
    try:
        box.terminate(wait=True)
    except modal.exception.NotFoundError:
        pass


def private_link(box, state, sid):
    connection = box.create_connect_token(user_metadata={"rayro": sid}, port=8080)
    url = urlparse(connection.url)
    if url.scheme != "https" or not re.fullmatch(r"[a-z0-9-]+\.w\.modal\.host", url.netloc):
        raise ValueError("Invalid host")
    return dict(**state, url=connection.url.rstrip("/"), token=connection.token)


@app.function(image=image, min_containers=0, max_containers=1, timeout=75, env=runtime,
              scaledown_window=8, memory=384, cpu=.25)
def provision(command, requested, image_id):
    sys.path.insert(0, "/opt/studio")
    from guest import packet, duration, DROP, LAUNCH
    from transfer import receive
    from runtime import window_times, START_LIMIT
    from concurrent.futures import ThreadPoolExecutor

    sid = command["session"]
    lifetime = duration(command)
    cutoff = requested + START_LIMIT
    deadline = cutoff
    started, box, ready = None, None, False

    def cancelled():
        return time.time() >= cutoff or closed(sid)

    def transfer():
        return packet(receive(command, os.environ["RAYRO_ORIGIN"], cancelled))

    def listening():
        return any(line.strip() == "Studio view ready" for line in box.stdout)

    try:
        if cancelled():
            return
        pool = ThreadPoolExecutor(max_workers=2)
        try:
            # Fetching the verified accessories and booting the preinstalled,
            # unprivileged Studio environment run concurrently.
            package = pool.submit(transfer)
            box = modal.Sandbox.create(
                *LAUNCH, app=app, name="studio-" + sid, image=modal.Image.from_id(image_id),
                region="eu", runtime="vm", cpu=(3,3), memory=(4096,4096),
                timeout=lifetime, include_oidc_identity_token=False)
            blob = package.result(timeout=max(0, cutoff - time.time()))
            if cancelled():
                return
            box.filesystem.write_bytes(blob, DROP)
            started, deadline = window_times(box.status(), lifetime, requested)
            if cancelled():
                return
            report(sid, "launch", deadline, started)
            probe = pool.submit(listening)
            if not probe.result(timeout=max(0, cutoff - time.time())) or cancelled():
                return
            report(sid, "ready", deadline, started)
            ready = not closed(sid)
        finally:
            pool.shutdown(wait=False, cancel_futures=True)
    except Exception as exc:
        print("Studio startup:", type(exc).__name__, flush=True)
    finally:
        if not ready:
            if box:
                shutdown(box)
            report(sid, "closed" if closed(sid) else "failed", deadline, started)


def execute(command):
    from guest import session_id
    from transfer import allowed
    from runtime import START_LIMIT
    from release import receipt
    sid = command.get("session")
    if not session_id(sid):
        return 400, {}
    action = command.get("action")
    name = "studio-" + sid
    if action == "stop":
        data.put("closed:" + sid, True)
        status = data.get("stage:" + sid, {}) or {}
        try:
            shutdown(modal.Sandbox.from_name(APP, name))
        except modal.exception.NotFoundError:
            pass
        return 200, {"stopped": True, "allocatedAt": status.get("allocatedAt"),
                     "unassigned": not status.get("allocatedAt")}
    if action == "check":
        record = installed(command.get("receipt"))
        if not record:
            return 200, {"phase": "updating"}
        return 200, {"phase": "available", "receipt": receipt(record, os.environ["RAYRO_SECRET"].encode())}
    if action == "status" or action == "alive":
        state = data.get("stage:" + sid, None)
        if closed(sid) or not state or state["expires"] < time.time():
            return 200, {"phase": "closed"}
        if state["phase"] != "ready":
            return 200, state
        try:
            box = modal.Sandbox.from_name(APP, name)
            if box.poll() is not None:
                return 200, {"phase": "closed"}
            if action == "alive":
                return 200, {"phase": "active"}
            return 200, private_link(box, state, sid)
        except modal.exception.NotFoundError:
            return 200, {"phase": "closed"}
    # Do not forward installation receipts to the transfer or to the guest.
    saved = command.pop("receipt", None)
    if not allowed(command):
        return 400, {}
    record = installed(saved)
    if not record:
        return 200, {"phase": "updating"}
    requested = int(time.time())
    initial = {"phase": "waiting", "expires": requested + START_LIMIT}
    if closed(sid) or not data.put("stage:" + sid, initial, skip_if_exists=True):
        return 409, {}
    provision.spawn(command, requested, record["image"])
    return 200, dict(initial, receipt=receipt(record, os.environ["RAYRO_SECRET"].encode()))



async def http(scope, receive, send):
    async def reply(status, obj):
        await send({"type": "http.response.start", "status": status, "headers": [
            (b"content-type", b"application/json"), (b"cache-control", b"private, no-store")]})
        await send({"type": "http.response.body", "body": json.dumps(obj).encode()})
    if scope["type"] == "lifespan":
        while True:
            event = await receive()
            if event["type"] == "lifespan.startup":
                await send({"type": "lifespan.startup.complete"})
            elif event["type"] == "lifespan.shutdown":
                await send({"type": "lifespan.shutdown.complete"})
                return
    if scope["type"] == "websocket":
        await send({"type": "websocket.close", "code": 1008})
        return
    if scope.get("method") != "POST" or scope.get("path") != "/" or scope.get("query_string"):
        return await reply(404, {})
    headers = dict(scope["headers"])
    body = bytearray()
    while True:
        event = await receive()
        if event["type"] != "http.request":
            return
        body.extend(event.get("body", b""))
        if len(body) > 1024:
            return await reply(413, {})
        if not event.get("more_body"):
            break
    if not authorized(headers, body):
        return await reply(403, {})
    try:
        command = json.loads(body)
        if not isinstance(command, dict):
            return await reply(400, {})
        status, response = await asyncio.to_thread(execute, command)
    except Exception as exc:
        # Do not log request content, user profile, credentials, or Studio output.
        print("Studio service:", type(exc).__name__)
        status, response = 503, {}
    await reply(status, response)


@app.function(image=image, secrets=[modal.Secret.from_name(NAME)], max_containers=2, env=runtime,
              min_containers=0, scaledown_window=8, timeout=55, memory=384, cpu=0.25)
@modal.asgi_app(label=os.environ.get("RAYRO_LABEL"))
def control():
    sys.path.insert(0, "/opt/studio")
    return http
