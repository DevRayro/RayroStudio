"""Build a blank, private Studio installation, with no account and no Rayro session.

Runs as an unprivileged user in a separate disposable Linux build container.
Only the official, signed Studio installer writes program files. No modifications
to Studio, client flags, or network interception.
"""
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess as sp
import sys
import time
from urllib.request import urlopen


HOME = Path("/home/studio")
DRIVE = HOME / ".wine/drive_c"
ROBLOX = DRIVE / "users/studio/AppData/Local/Roblox"
DROP = HOME / "drop"
KIT = Path("/opt/atelier")
CACHE = HOME / "release.json"
RELEASE = "https://clientsettingscdn.roblox.com/v2/client-version/WindowsStudio64"
OFFICIAL = "https://setup.rbxcdn.com/"
CA = "/etc/ssl/certs/ca-certificates.crt"


def fetch(link, limit):
    with urlopen(link, timeout=18) as response:
        if response.status != 200 or response.url != link:
            raise OSError("Unexpected release response")
        data = response.read(limit + 1)
        if not data or len(data) > limit:
            raise OSError("Unexpected release size")
        return data


def is_version(v):
    return isinstance(v, str) and re.fullmatch(r"version-[0-9a-f]{16}", v) is not None


def current():
    version = json.loads(fetch(RELEASE, 8192))["clientVersionUpload"]
    if not is_version(version):
        raise ValueError("Invalid public Studio version")
    return version


def signature(exe):
    """Check Authenticode, its trusted signing chain and the Roblox signer."""
    result = sp.run(["osslsigncode", "verify", "-CAfile", CA, "-in", str(exe)], timeout=25,
                    stdout=sp.PIPE, stderr=sp.STDOUT, text=True)
    if result.returncode or not any("Subject:" in line and
        "/O=Roblox Corporation/CN=Roblox Corporation" in line for line in result.stdout.splitlines()):
        raise RuntimeError("Roblox signature not verified")


def process(*args):
    return sp.Popen(args, stdin=sp.DEVNULL, stdout=sp.DEVNULL, stderr=sp.DEVNULL)


def initialize():
    if os.getuid() == 0:
        raise RuntimeError("Use the studio user")
    os.umask(0o077)
    os.chdir(HOME)
    os.environ.update(HOME=str(HOME), USER="studio", DISPLAY=":3", WINEDEBUG="-all",
                      PATH="/opt/wine-stable/bin:/usr/local/bin:/usr/bin:/bin",
                      BROWSER="firefox-esr --private-window %s")
    x = process("Xvfb", ":3", "-screen", "0", "1280x768x24", "+extension", "GLX", "-nolisten", "tcp")
    for _ in range(180):
        if Path("/tmp/.X11-unix/X3").is_socket():
            break
        if x.poll() is not None:
            raise RuntimeError("Display failed")
        time.sleep(0.02)
    wm = process("openbox", "--config-file", str(KIT / "openbox.xml"))
    return x, wm


def manifest(version):
    if not is_version(version):
        raise ValueError("Invalid version")
    lines = fetch(OFFICIAL + version + "-rbxManifest.txt", 8_000_000).decode().splitlines()
    if len(lines) < 2000 or len(lines) % 2:
        raise ValueError("Incomplete manifest")
    result = {}
    for raw, digest in zip(lines[::2], lines[1::2]):
        path = Path(raw.replace("\\", "/"))
        if path.is_absolute() or ".." in path.parts or not path.name or not re.fullmatch("[0-9a-f]{32}", digest):
            raise ValueError("Invalid manifest")
        result[str(path)] = digest
    if "RobloxStudioBeta.exe" not in result:
        raise ValueError("Missing executable")
    return result


def confirm_files(folder, vendor):
    # The installer places fonts and Qt plug-ins in subfolders that aren't
    # included in the manifest. Resolve those by name, never outside the release.
    files = defaultdict(list)
    for path in folder.rglob("*"):
        if not path.is_symlink() and path.is_file():
            files[path.name.lower()].append(path)
    used = set()
    for name, digest in vendor.items():
        local = folder / name
        candidates = files.get(local.name.lower(), ())
        choices = [local] if local in candidates else candidates
        for path in choices:
            if path in used or not path.resolve().is_relative_to(folder):
                continue
            with path.open("rb") as source:
                # Match vendor checksums only to test completeness. Authenticity
                # is established separately with HTTPS and Authenticode.
                value = hashlib.file_digest(source, lambda: hashlib.md5(usedforsecurity=False))
            if value.hexdigest() == digest:
                used.add(path)
                break
        else:
            raise ValueError("Studio files do not match the published release")
    return len(used)


def install(version):
    if not is_version(version) or CACHE.exists() or any(DROP.iterdir()) or DRIVE.exists():
        raise ValueError("Build requires an empty environment")
    x, wm = initialize()
    setup = HOME / "RobloxStudioInstaller.exe"
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            download = pool.submit(fetch, OFFICIAL + setup.name, 64_000_000)
            listing = pool.submit(manifest, version)
            # Do not request the optional Wine Mono / Gecko developer runtimes
            # while preparing the empty prefix. Studio itself runs unmodified.
            sp.run(["wine", "wineboot", "-i"], stdout=sp.DEVNULL, stderr=sp.DEVNULL, check=True,
                   timeout=45, env={**os.environ, "WINEDLLOVERRIDES": "mscoree,mshtml="})
            setup.write_bytes(download.result())
            signature(setup)
            official = listing.result()
        if current() != version:
            raise RuntimeError("New release during build")
        folder = ROBLOX / "Versions" / version
        exe = folder / "RobloxStudioBeta.exe"
        installer = process("wine", str(setup))
        print("Studio setup verified", flush=True)
        for i in range(90):
            if exe.is_file() and i >= 7:
                count = sum(1 for _ in folder.rglob("*"))
                if count >= len(official):
                    try:
                        signature(exe)
                        checked = confirm_files(folder, official)
                        break
                    except (ValueError, OSError):
                        pass
            if installer.poll() is not None and not exe.is_file():
                raise RuntimeError("Studio setup ended before installation")
            time.sleep(1)
        else:
            raise TimeoutError("Incomplete installation")
        if current() != version:
            raise RuntimeError("New release during build")
        print("Verified", checked, "files", flush=True)
    finally:
        sp.run(["wineserver", "-k"], timeout=10)
        sp.run(["wineserver", "-w"], timeout=20)
        setup.unlink(missing_ok=True)
        for proc in (wm, x):
            if proc.poll() is None:
                proc.terminate()
            proc.wait(timeout=6)
    from system_handler import register
    register(exe)
    with exe.open("rb") as content:
        digest = hashlib.file_digest(content, "sha256").hexdigest()
    CACHE.write_text(json.dumps({"version": version, "checked": checked, "sha256": digest}))
    print("Release verified", flush=True)


if __name__ == "__main__":
    install(sys.argv[1])
