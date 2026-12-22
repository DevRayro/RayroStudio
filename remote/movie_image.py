"""Temporary offline Rayro exports. This deployment is separate from interactive Studio sessions."""
from pathlib import Path

import modal

ROOT = Path(__file__).resolve().parent
image = (modal.Image.debian_slim(python_version="3.11")
         .apt_install("ffmpeg", "fonts-liberation", "fonts-noto-color-emoji", "fonts-noto-cjk")
         .pip_install("playwright==1.66.1")
         .run_commands("python -m playwright install --with-deps chromium --only-shell")
         .add_local_dir(ROOT.parent / ".wrangler" / "offline-player", "/opt/player", copy=True)
         .add_local_file(ROOT / "movie_render.py", "/opt/engine/movie_render.py", copy=True))
