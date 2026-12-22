"""Materialize a verified Roblox accessory in a disposable Windows session."""
import base64
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LIMIT = 12 * 60


def session_id(value):
    return bool(isinstance(value, str) and re.fullmatch(r"[a-f0-9]{32}", value))


def files(data):
    sid = data["session"]
    if not session_id(sid):
        raise ValueError("session")
    for field in ("mesh", "image"):
        if not isinstance(data[field], str) or not re.fullmatch(r"[1-9]\d{0,15}", data[field], re.ASCII):
            raise ValueError(field)
    for field, cap in [("name", 100), ("description", 1200)]:
        if not isinstance(data[field], str) or len(data[field]) > cap or "\0" in data[field]:
            raise ValueError(field)
    model = data["file"]
    if not isinstance(model, str) or not 40 <= len(model) <= 131072:
        raise ValueError("size")
    binary = base64.b64decode(model, validate=True)
    if not binary.startswith(b"<roblox!\x89\xff\r\n\x1a\n") or base64.b64encode(binary).decode() != model:
        raise ValueError("model")

    def render(source):
        return source.replace("%%MESH%%", data["mesh"]).replace("%%IMAGE%%", data["image"]).replace("%%RBXM%%", model)

    # No user-supplied Lua. Only the exact binary extracted and verified by the Roblox engine.
    select = render((ROOT / "select.luau").read_text(encoding="utf-8"))
    plugin = render((ROOT / "plugin.luau").read_text(encoding="utf-8").replace("%%SELECT%%", select))
    settings = dict(session=sid, name=data["name"], description=data["description"], seconds=LIMIT)
    return {
        "session.json": json.dumps(settings).encode(),
        "Masque.rbxm": binary,
        "select.luau": select.encode(),
        "Rayro.lua": plugin.encode(),
        "atelier.rbxlx": (ROOT / "atelier.rbxlx").read_bytes(),
        "StudioView.cs": (ROOT / "StudioView.cs").read_bytes(),
    }


def run(sandbox, payload, install=True):
    script = (ROOT / "start.ps1").read_text(encoding="utf-8")
    if install:
        script = (ROOT / "install.ps1").read_text(encoding="utf-8") + "\n" + script
    for name, body in payload.items():
        sandbox.filesystem.write_bytes(body, "C:/Rayro/" + name)
    return sandbox.exec("powershell.exe", "-STA", "-NonInteractive", "-NoProfile", "-Command", script, timeout=LIMIT)
