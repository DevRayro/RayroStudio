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
# Only source files are mounted. The Windows guests never get the control secret.
image = modal.Image.debian_slim(python_version="3.11")
for file in ("guest.py", "windows_transfer.py", "windows_lifecycle.py", "install.ps1", "start.ps1", "StudioView.cs", "select.luau", "plugin.luau", "panel.luau", "atelier.rbxlx"):
    image = image.add_local_file(root / file, "/opt/studio/" + file)


def authorized(headers, body):
    timestamp = headers.get(b"x-rayro-time", b"")
    if len(timestamp) != 10 or not timestamp.isdigit() or abs(int(timestamp) - time.time()) > 90:
        return False
    expected = hmac.new(os.environ["RAYRO_SECRET"].encode(), timestamp + b"." + body, hashlib.sha256)
    return hmac.compare_digest(expected.hexdigest().encode(), headers.get(b"x-rayro-signature", b""))


def report(sid, phase, expires, allocated_at=None):
    """No connection secret, profile data or accessory in the progress table."""
    status = {"phase": phase, "expires": expires}
    if allocated_at is not None:
        status["allocatedAt"] = allocated_at
    data.put("stage:" + sid, status)
    print("Windows:", phase, flush=True)


def closed(sid):
    return bool(data.get("closed:" + sid, False))


@app.function(image=image, min_containers=0, max_containers=1, timeout=615, env={"RAYRO_ORIGIN": os.environ.get("RAYRO_ORIGIN","")},
              scaledown_window=8, memory=384, cpu=0.25)
def provision(command, requested):
    sys.path.insert(0, "/opt/studio")
    from guest import run, LIMIT
    from windows_transfer import receive
    from windows_lifecycle import allocated, window_times, INSTALL_SECONDS, QUEUE_SECONDS

    sid = command["session"]
    name = "studio-" + sid
    deadline = requested + QUEUE_SECONDS
    started = None
    cutoff = deadline
    box = None
    ready = False

    def cancelled():
        return closed(sid) or time.time() >= cutoff

    try:
        if cancelled():
            return
        report(sid, "waiting", deadline)
        # No persistent volume, public port or identity token. The control
        # service's signing secret is not present in this function either.
        box = modal.Sandbox.create(
            app=app,
            name=name,
            image=modal.Image.from_name("modal/base/windows-server:2026-12-17"),
            cpu=2,
            memory=6144,
            region="eu",
            timeout=LIMIT,
            include_oidc_identity_token=False,
        )
        # A newly created Sandbox may have an ID while still waiting for EU
        # capacity. Do not send files, start the installer or spend the user's
        # twelve minutes before the VM is assigned and running.
        state = allocated(box, requested, lambda: closed(sid),
                          lambda: report(sid, "windows", deadline))
        if state is None:
            return
        started, deadline = window_times(state, LIMIT, requested)
        cutoff = min(started + INSTALL_SECONDS, deadline)
        if cancelled():
            return
        report(sid, "windows", deadline, started)
        payload = receive(command, os.environ["RAYRO_ORIGIN"], cancelled)
        if cancelled():
            return
        prepare = box.exec("powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
                           "New-Item -ItemType Directory -Force -Path C:/Rayro | Out-Null", timeout=35)
        if prepare.wait() != 0 or cancelled():
            return
        report(sid, "install", deadline, started)
        process = run(box, payload)
        for line in process.stdout:
            if "Studio signature confirmed" in line:
                if cancelled():
                    return
                report(sid, "launch", deadline, started)
            if "Studio view ready" in line:
                if cancelled():
                    return
                report(sid, "ready", deadline, started)
                ready = not closed(sid)
                return
    except Exception as exc:
        print("Provision:", type(exc).__name__, flush=True)
    finally:
        if not ready:
            if box:
                try:
                    box.terminate(wait=True)
                except modal.exception.NotFoundError:
                    pass
            report(sid, "closed" if closed(sid) else "failed", deadline, started)


def execute(command):
    from guest import session_id
    from windows_transfer import allowed
    from windows_lifecycle import QUEUE_SECONDS
    sid = command.get("session")
    if not session_id(sid):
        return 400, {}
    action = command.get("action")
    name = "studio-" + sid
    if action == "stop":
        # Set the tombstone first, including if the background request hasn't
        # received its VM yet. Provision checks again immediately after creation.
        data.put("closed:" + sid, True)
        status = data.get("stage:" + sid, {}) or {}
        try:
            modal.Sandbox.from_name(APP, name).terminate(wait=True)
        except modal.exception.NotFoundError:
            pass
        return 200, {"stopped": True, "allocatedAt": status.get("allocatedAt"),
                     "unassigned": status.get("phase") == "waiting"}
    if action == "status":
        state = data.get("stage:" + sid, None)
        if closed(sid) or not state or state["expires"] < time.time():
            return 200, {"phase": "closed"}
        if state["phase"] != "ready":
            return 200, state
        try:
            box = modal.Sandbox.from_name(APP, name)
            connection = box.create_connect_token(user_metadata={"rayro": sid}, port=8080)
        except modal.exception.NotFoundError:
            return 200, {"phase": "closed"}
        url = urlparse(connection.url)
        if url.scheme != "https" or not re.fullmatch(r"[a-z0-9-]+\.w\.modal\.host", url.netloc):
            return 502, {}
        return 200, dict(**state, url=connection.url.rstrip("/"), token=connection.token)
    if not allowed(command):
        return 400, {}
    requested = int(time.time())
    initial = {"phase": "waiting", "expires": requested + QUEUE_SECONDS}
    if closed(sid) or not data.put("stage:" + sid, initial, skip_if_exists=True):
        return 409, {}
    provision.spawn(command, requested)
    return 200, initial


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


@app.function(image=image, secrets=[modal.Secret.from_name(NAME)], max_containers=2,
              min_containers=0, scaledown_window=8, timeout=55, memory=384, cpu=0.25)
@modal.asgi_app(label=os.environ.get("RAYRO_LABEL"))
def control():
    sys.path.insert(0, "/opt/studio")
    return http
