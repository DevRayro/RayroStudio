"""Read the selected binary artifacts directly, during application startup.

No long-lived key or interactive login. No user-provided destination, headers
or executable payload. Never log the body or the one-time transfer access.
"""
import json
import re
import time
from urllib.error import URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from guest import files, session_id, duration


class Direct(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def allowed(command):
    if not isinstance(command, dict):
        return False
    try:
        duration(command)
    except ValueError:
        return False
    return (set(command) - {"minutes"} == {"session", "action", "access"}
            and command["action"] == "start" and session_id(command["session"])
            and isinstance(command["access"], str)
            and bool(re.fullmatch(r"[a-zA-Z0-9_-]{43}", command["access"])))


def receive(command, origin, cancelled, opener=None):
    if not allowed(command) or not re.fullmatch(r"https://[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev", origin):
        raise ValueError("configuration")
    client = opener or build_opener(Direct)
    endpoint = origin + "/api/desktop/files?id=" + command["session"]
    headers = {"Authorization": "Bearer " + command["access"], "Origin": origin,
               "X-Rayro": "studio", "User-Agent": "Rayro-Studio/1"}
    for i in range(3):
        if cancelled():
            raise TimeoutError("closed")
        try:
            with client.open(Request(endpoint, headers=headers), timeout=10) as response:
                if response.status != 200:
                    raise ValueError("response")
                data = response.read(900_001)
                if len(data) > 900_000:
                    raise ValueError("file size")
                packet = json.loads(data)
            break
        except (URLError, OSError) as exc:
            if getattr(exc, "code", 500) < 500 or i == 2:
                raise
            time.sleep(.45)
    if packet.get("session") != command["session"]:
        raise ValueError("unexpected file")
    payload = files(packet, duration(command), origin=origin)
    if cancelled():
        raise TimeoutError("closed")
    try:
        # This access also expires 35 s after the first successful GET,
        # regardless of whether the acknowledgment makes it back.
        with client.open(Request(endpoint, headers=headers, data=b""), timeout=6) as response:
            response.read(128)
    except (OSError, URLError):
        pass
    return payload
