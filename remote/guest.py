"""Materialize verified Roblox accessories in a disposable Windows session."""
import base64
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LIMIT = 12 * 60
MAX_MASKS = 6


def session_id(value):
    return bool(isinstance(value, str) and re.fullmatch(r"[a-f0-9]{32}", value))


def validate(row):
    if not isinstance(row, dict):
        raise ValueError("model")
    for field in ("mesh", "image"):
        if not isinstance(row[field], str) or not re.fullmatch(r"[1-9]\d{0,15}", row[field], re.ASCII):
            raise ValueError(field)
    for field, cap in [("name", 100), ("description", 1200)]:
        if not isinstance(row[field], str) or len(row[field]) > cap or "\0" in row[field]:
            raise ValueError(field)
    model = row["file"]
    if not isinstance(model, str) or not 40 <= len(model) <= 131072:
        raise ValueError("size")
    binary = base64.b64decode(model, validate=True)
    if not binary.startswith(b"<roblox!\x89\xff\r\n\x1a\n") or base64.b64encode(binary).decode() != model:
        raise ValueError("model")
    return binary


def files(data):
    sid = data["session"]
    if not session_id(sid):
        raise ValueError("session")
    extra = data.get("additional", [])
    prepared = data.get("prepared") is True
    if not isinstance(extra, list) or len(extra) >= MAX_MASKS or (extra and not prepared):
        raise ValueError("selection")
    settings = dict(session=sid, names=[], descriptions=[], seconds=LIMIT)
    payload = {}
    seen = set()
    rows = []
    for number, item in enumerate([data, *extra], start=1):
        binary = validate(item)
        key = (item["mesh"], item["image"])
        if key in seen:
            raise ValueError("duplicate")
        seen.add(key)
        settings["names"].append(item["name"])
        settings["descriptions"].append(item["description"])
        filename = "Masque.rbxm" if number == 1 else f"Masque-{number:02d}.rbxm"
        payload[filename] = binary
        # The only data embedded into Luau are canonical base64 and numeric IDs.
        # Never put the submitted name or description in a script, argument or filename.
        rows.append('    {mesh="%s", image="%s", file="%s"},' % (*key, item["file"]))

    source = (ROOT / "select.luau").read_text(encoding="utf-8").replace("%%MODELS%%", "\n".join(rows))
    run_script = source + "\nopenMasks()\n"
    toolbar = (ROOT / "plugin.luau").read_text(encoding="utf-8")
    toolbar = toolbar.replace("%%PANEL%%", (ROOT / "panel.luau").read_text(encoding="utf-8"))
    toolbar = toolbar.replace("%%SELECT%%", source).replace("%%PREPARED%%", "true" if prepared else "false")
    return {
        **payload,
        "session.json": json.dumps(settings).encode(),
        "select.luau": run_script.encode(),
        "Rayro.lua": toolbar.encode(),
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
