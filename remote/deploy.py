"""Initialise a dedicated Modal signing secret and add only STUDIO_REMOTE to Workers."""
import argparse
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import modal

ROOT = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--init", action="store_true", help="create the secret and configure Cloudflare once")
args = parser.parse_args()
os.umask(0o077)
config = ROOT.parent / "private" / "bridge.json"
if args.init:
    if config.exists():
        sys.exit("Configuration exists. Use deploy.py without --init.")
    config.parent.mkdir(mode=0o700, exist_ok=True)
    state = {"label": "rayro-" + secrets.token_hex(14), "secret": secrets.token_urlsafe(36)}
    modal.Secret.objects.create("rayro-studio-access", {"RAYRO_SECRET": state["secret"]})
    config.write_text(json.dumps(state), encoding="utf-8")
elif config.exists():
    state = json.loads(config.read_text(encoding="utf-8"))
else:
    # The label alone is enough for redeployments. No signing secret required.
    state = {"label": os.environ.get("RAYRO_LABEL", "")}

if not re.fullmatch("rayro-[a-f0-9]{28}", state["label"]):
    sys.exit("Set RAYRO_LABEL to the label of the existing deployment.")
subprocess.run(["modal", "deploy", "bridge.py"], cwd=ROOT, check=True,
               env={**os.environ, "RAYRO_LABEL": state["label"]})
base = modal.Function.from_name("rayro-studio-control", "control").get_web_url().rstrip("/")
if not re.fullmatch(r"https://[a-z0-9-]+\.(?:[a-z0-9-]+\.)?modal\.run", base):
    sys.exit("Unexpected deployment host.")
if args.init or (config.exists() and state.get("url") != base + "/"):
    state["url"] = base + "/"
    value = json.dumps({k: state[k] for k in ("secret", "url")})
    subprocess.run(["node", "node_modules/wrangler/bin/wrangler.js", "secret", "put", "STUDIO_REMOTE"],
                   cwd=ROOT.parent, input=value.encode(), check=True)
    config.write_text(json.dumps(state), encoding="utf-8")
