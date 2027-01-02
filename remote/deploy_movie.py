"""Build the isolated player and deploy the signed Rayro video service."""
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
parser.add_argument("--init", action="store_true", help="configure the service secret on both providers")
parser.add_argument("--origin", help="HTTPS workers.dev URL of your Rayro app")
parser.add_argument("--config", type=Path, default=ROOT.parent / "private" / "video.json")
args = parser.parse_args()
os.umask(0o077)
config = args.config.resolve()
config.parent.mkdir(mode=0o700, exist_ok=True, parents=True)
if config.exists():
    if args.init:
        sys.exit("Configuration exists. Redeploy without --init.")
    state = json.loads(config.read_text(encoding="utf-8"))
else:
    state = {"label": os.environ.get("RAYRO_VIDEO_LABEL", ""), "origin": args.origin or ""}
    if args.init:
        state["label"] = "video-" + secrets.token_hex(14)
if not re.fullmatch("video-[a-f0-9]{28}", state["label"]):
    sys.exit("Missing RAYRO_VIDEO_LABEL.")
if not re.fullmatch(r"https://[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev", state["origin"]):
    sys.exit("Expected your production https://<app>.<account>.workers.dev origin.")
if args.origin and state["origin"] != args.origin:
    sys.exit("The origin does not match the existing deployment.")
subprocess.run(["npm", "run", "build:player"], cwd=ROOT.parent, check=True)
from movie_image import image
image_id = image.build().object_id
if not image_id.startswith("im-"):
    sys.exit("Build failed.")
if args.init:
    state["secret"] = secrets.token_urlsafe(36)
    modal.Secret.objects.create("rayro-video-access", {"RAYRO_VIDEO_SECRET": state["secret"]})
    config.write_text(json.dumps(state), encoding="utf-8")
subprocess.run(
    ["modal", "deploy", "movie_service.py"], cwd=ROOT, check=True, env={
        **os.environ, "RAYRO_VIDEO_LABEL": state["label"],
        "RAYRO_ORIGIN": state["origin"], "RAYRO_IMAGE": image_id,
    })
url = modal.Function.from_name("rayro-video-control", "control").get_web_url().rstrip("/") + "/"
if not re.fullmatch(r"https://[a-z0-9-]+\.(?:[a-z0-9-]+\.)?modal\.run/", url):
    sys.exit("Unexpected deployment host.")
if state.get("url") and url != state["url"]:
    sys.exit("Unexpected change in the control URL.")
if state.get("secret"):
    value = json.dumps({"secret": state["secret"], "url": url, "origin": state["origin"]})
    subprocess.run(["node", "node_modules/wrangler/bin/wrangler.js", "secret", "put", "RENDER_SERVICE"],
                   cwd=ROOT.parent, input=value.encode(), check=True)
    del state["secret"]
state["url"] = url
config.write_text(json.dumps(state), encoding="utf-8")
# Only advertise the new player once its deployment and URL have succeeded.
# Older installations have no such binding and keep device export for UGC.
subprocess.run(["node", "node_modules/wrangler/bin/wrangler.js", "secret", "put", "RENDER_PLAYER"],
               cwd=ROOT.parent, input=b"originals-v1", check=True)
print("Video service verified.")
