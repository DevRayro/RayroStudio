"""Control only. Rendered files never pass through .spawn(), Dicts, or logs."""
import asyncio
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import sys
import time

import modal

ROOT = Path(__file__).resolve().parent
app = modal.App("rayro-video-control")
seen = modal.Dict.from_name("rayro-video-once", create_if_missing=True)
image = modal.Image.debian_slim(python_version="3.11").add_local_file(
    ROOT / "movie_io.py", "/opt/control/movie_io.py")
env = {k: os.environ.get(k, "") for k in ("RAYRO_IMAGE", "RAYRO_ORIGIN")}


@app.function(image=image, env=env, cpu=(.25, .5), memory=(768, 896), min_containers=0,
              max_containers=1, region="eu", scaledown_window=8, timeout=550, retries=0)
def produce(command):
    sys.path.insert(0, "/opt/control")
    from movie_io import coordinator
    coordinator(app, command)


def authorized(headers, body):
    timestamp = headers.get(b"x-rayro-time", b"")
    if len(timestamp) != 10 or not timestamp.isdigit() or abs(int(timestamp) - time.time()) > 90:
        return False
    expected = hmac.new(os.environ["RAYRO_VIDEO_SECRET"].encode(), timestamp + b"." + body, hashlib.sha256)
    return hmac.compare_digest(expected.hexdigest().encode(), headers.get(b"x-rayro-signature", b""))


def execute(command):
    if (not isinstance(command, dict)
            or set(command) != {"session", "token", "expires", "origin"}
            or command.get("origin") != os.environ["RAYRO_ORIGIN"]
            or not re.fullmatch(r"https://[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev", command["origin"])
            or not re.fullmatch("[a-f0-9]{32}", str(command.get("session")))
            or not re.fullmatch("[A-Za-z0-9_-]{43}", str(command.get("token")))
            or type(command.get("expires")) is not int
            or not time.time() + 15 < command["expires"] < time.time() + 555):
        return 400, {}
    # Replayed signed commands must never allocate multiple machines.
    if seen.put(command["session"], command["expires"], skip_if_exists=True):
        produce.spawn(command)
    return 200, {"accepted": True}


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
        return await send({"type": "websocket.close", "code": 1008})
    if scope.get("method") != "POST" or scope.get("path") != "/" or scope.get("query_string"):
        return await reply(404, {})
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
    if not authorized(dict(scope["headers"]), body):
        return await reply(403, {})
    try:
        status, response = await asyncio.to_thread(execute, json.loads(body))
    except Exception:
        status, response = 503, {}
    await reply(status, response)


@app.function(image=image, env=env, secrets=[modal.Secret.from_name("rayro-video-access")],
              max_containers=1, min_containers=0, scaledown_window=8, timeout=40, memory=384, cpu=.25)
@modal.asgi_app(label=os.environ.get("RAYRO_VIDEO_LABEL"))
def control():
    return http
