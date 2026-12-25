"""Materialize verified Roblox accessories in an isolated, preinstalled Studio session."""
import base64
import io
import zipfile
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LIMIT = 12 * 60
MINUTES = range(1, 25)
MAX_MASKS = 6


def duration(command):
    """Only the signed start message controls the lifetime, never a file."""
    minutes = command.get("minutes", LIMIT // 60)
    if type(minutes) is not int or minutes not in MINUTES:
        raise ValueError("duration")
    return minutes * 60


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


def files(data, seconds=LIMIT, *, origin=None):
    if type(seconds) is not int or seconds not in [n * 60 for n in MINUTES]:
        raise ValueError("duration")
    sid = data["session"]
    if not session_id(sid):
        raise ValueError("session")
    extra = data.get("additional", [])
    prepared = data.get("prepared") is True
    if not isinstance(extra, list) or len(extra) >= MAX_MASKS or (extra and not prepared):
        raise ValueError("selection")
    settings = dict(session=sid, names=[], descriptions=[], seconds=seconds)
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
    # A short-lived read-only status signal for scheduled multi-mask sessions.
    # Neither the URL nor the permission is taken from a user-controlled field.
    progress = data.get("progress")
    endpoint = ""
    if progress is not None:
        if (not prepared or not extra or not isinstance(progress, str)
                or not re.fullmatch(r"[a-zA-Z0-9_-]{43}", progress)
                or not isinstance(origin, str)
                or not re.fullmatch(r"https://[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev", origin)):
            raise ValueError("progress")
        endpoint = origin + "/api/desktop/progress"
    toolbar = toolbar.replace("%%PROGRESS_URL%%", endpoint).replace("%%PROGRESS_TOKEN%%", progress or "")
    toolbar = toolbar.replace("%%SELECT%%", source).replace("%%PREPARED%%", "true" if prepared else "false")
    return {
        **payload,
        "session.json": json.dumps(settings).encode(),
        "select.luau": run_script.encode(),
        "Rayro.lua": toolbar.encode(),
        "atelier.rbxlx": (ROOT / "atelier.rbxlx").read_bytes(),

    }



def packet(payload):
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, value in payload.items():
            if name in ("atelier.rbxlx", "session.json", "select.luau", "Rayro.lua") or re.fullmatch(
                r"Masque(?:-0[2-6])?\.rbxm", name):
                archive.writestr(name, value)
            else:
                raise ValueError("filename")
        for script in ("surface.py", "studio_view.py", "keyboard.xrm"):
            archive.writestr(script, (ROOT / script).read_bytes())
    return output.getvalue()


DROP = "/home/studio/drop/session.zip"
LAUNCH = ["/usr/sbin/runuser", "-u", "studio", "--", "/usr/bin/python3", "-u", "-c", '''
import sys, time, zipfile, runpy
sys.path.insert(0, "/opt/atelier")
from bootstrap import initialize, process, DROP
path = str(DROP / "session.zip")
display_pair = initialize()
# Warm the blank user environment while the selected files travel.
# No account, URI, Studio flag or personal file is passed to the warmup.
process("wineserver", "-p18").wait(timeout=8)
boot = process("wine", "cmd", "/c", "exit")
until=time.monotonic()+35
while not zipfile.is_zipfile(path) and time.monotonic()<until:
    if (DROP / "closed").exists():
        sys.exit(0)
    time.sleep(.035)
if (DROP / "closed").exists() or not zipfile.is_zipfile(path):
    sys.exit(1)
sys.path.insert(1, path)
runpy.run_module("studio_view", run_name="__main__", init_globals={"display_pair": display_pair})
''']
