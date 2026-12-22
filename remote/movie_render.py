"""Create an MP4 offline in a single-use, network-disabled container.

The renderer gets a project and a closed set of byte strings. It never gets a
callback URL, authorization header, storage credential or Rayro login.
"""
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import time
from urllib.parse import parse_qs, urlsplit

ORIGIN = "https://render.invalid"
STEP = 700_000
MAX_VIDEO = 32_000_000
MIME = {".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm",
        ".woff2": "font/woff2", ".html": "text/html"}


def asset_name(url):
    """Match the same local resource irrespective of the selected profile."""
    if not url.startswith(ORIGIN + "/"):
        return url
    u = urlsplit(url)
    query = parse_qs(u.query)
    if u.path in ("/api/3d", "/api/asset"):
        return u.path + "?id=" + query.get("id", [""])[0]
    if u.path == "/api/part":
        return u.path + "?key=" + query.get("key", [""])[0]
    return u.path


def routes(root, files):
    # No path derived from a request is ever opened on disk.
    bundle = {"/": ("text/html", (root / "index.html").read_bytes())}
    for path in (root / "assets").iterdir():
        if path.is_file() and path.suffix in MIME:
            bundle["/assets/" + path.name] = (MIME[path.suffix], path.read_bytes())

    def intercept(route):
        name = asset_name(route.request.url)
        resource = bundle.get(name) or files.get(name)
        if route.request.method != "GET" or resource is None:
            return route.abort("blockedbyclient")
        kind, data = resource
        route.fulfill(status=200, body=data, content_type=kind, headers={
            "Access-Control-Allow-Origin": ORIGIN, "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; "
                "worker-src blob:; style-src 'self'; connect-src 'self' blob: data:; "
                "img-src 'self' blob: data: https://*.rbxcdn.com; font-src 'self'; base-uri 'none'",
        })

    return intercept


def validate(video, params):
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries",
         "stream=codec_name,nb_frames,width,height,duration,sample_rate,channels",
         "-of", "json", str(video)], timeout=12, capture_output=True, check=True)
    streams = json.loads(probe.stdout)["streams"]
    v = streams[0]
    if (v["codec_name"] != "h264" or v["height"] != params["height"]
            or v["width"] != params["width"] or int(v["nb_frames"]) != params["frames"]
            or abs(float(v["duration"]) - params["frames"] / params["fps"]) > .002):
        raise ValueError("video")
    if len(streams) != 1 + bool(params["samples"]):
        raise ValueError("tracks")
    if params["samples"]:
        audio = streams[1]
        if (audio["codec_name"] != "aac" or audio["channels"] != 2
                or int(audio["sample_rate"]) != 48_000
                or abs(float(audio["duration"]) - params["samples"] / 48_000) > .04):
            raise ValueError("audio")


def encode(page, params, root, deadline):
    sound, video = root / "sound.raw", root / "film.mp4"
    args = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin",
            "-f", "image2pipe", "-framerate", str(params["fps"]), "-vcodec", "png", "-i", "pipe:0"]
    if params["samples"]:
        with sound.open("wb") as file:
            for offset in range(0, params["samples"], 144_000):
                block = page.evaluate("o => window.offline.audio(o)", offset)
                file.write(base64.b64decode(block, validate=True))
        if sound.stat().st_size != params["samples"] * 4:
            raise ValueError("pcm")
        args += ["-f", "s16le", "-ar", "48000", "-ac", "2", "-i", str(sound), "-c:a", "aac", "-b:a", "160k"]
    args += ["-c:v", "libx264", "-preset", "veryfast", "-threads", "3", "-crf", "17",
             "-profile:v", "high", "-vf", "scale=out_color_matrix=bt709",
             "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
             "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(video)]
    process = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        last, data = 0, None
        for index in range(params["frames"]):
            if time.monotonic() > deadline:
                raise TimeoutError()
            if time.monotonic() - last > 3:
                last = time.monotonic()
                if video.exists() and video.stat().st_size > MAX_VIDEO:
                    yield "error", "size"
                    return
                yield "progress", 10 + 82 * index // params["frames"]
            block = page.evaluate("i => window.offline.frame(i)", index)
            if block:
                data = base64.b64decode(block, validate=True)
            if not data:
                raise ValueError("frame")
            process.stdin.write(data)
        process.stdin.close()
        if process.wait(timeout=20):
            raise ValueError("encoding")
    finally:
        if process.poll() is None:
            process.kill()
            process.wait()
    yield "progress", 93
    if not 0 < video.stat().st_size <= MAX_VIDEO:
        yield "error", "size"
        return
    validate(video, params)
    digest = hashlib.sha256()
    with video.open("rb") as file:
        while chunk := file.read(STEP):
            digest.update(chunk)
            yield "chunk", chunk
    yield "done", {"sha": digest.hexdigest(), "size": video.stat().st_size, "frames": params["frames"]}


def render(ticket, files, root=Path("/opt/player"), seconds=365):
    from playwright.sync_api import sync_playwright
    stage = "engine"
    deadline = time.monotonic() + min(365, seconds)
    try:
        with tempfile.TemporaryDirectory() as work, sync_playwright() as pw:
            browser = pw.chromium.launch(args=[
                "--enable-unsafe-swiftshader", "--use-gl=angle", "--use-angle=swiftshader",
                "--disable-dev-shm-usage", "--disable-background-networking"])
            try:
                page = browser.new_page(service_workers="block", viewport={"width": 1280, "height": 720})
                page.set_default_timeout(15_000)
                page.route("**/*", routes(root, files))
                page.goto(ORIGIN + "/")
                page.wait_for_function("() => !!window.offline")
                stage = "audio"
                params = page.evaluate("p => window.offline.start(p)", ticket)
                if (params["frames"] not in range(1, 5401) or params["fps"] not in (24, 30, 60)
                        or params["samples"] not in range(4_320_001)):
                    raise ValueError("duration")
                stage = "media"
                yield from encode(page, params, Path(work), deadline)
                page.evaluate("() => window.offline.finish()")
            finally:
                browser.close()
    except TimeoutError:
        yield "error", "timeout"
    except (subprocess.SubprocessError, BrokenPipeError, ValueError):
        yield "error", "encoding"
    except Exception:
        # Never pass file data, untrusted filenames or browser errors to logs.
        yield "error", stage


def run():
    """Only numeric progress and bounded status codes go to stdout."""
    from zipfile import ZipFile
    with ZipFile("/tmp/movie.zip") as archive:
        manifest = json.loads(archive.read("plan"))
        files = {key: (mime, archive.read(str(i))) for i, (key, mime) in enumerate(manifest["files"])}
    Path("/tmp/movie.zip").unlink()
    with Path("/tmp/output.mp4").open("xb") as target:
        for phase, value in render(manifest["ticket"], files, seconds=manifest["seconds"]):
            if phase == "chunk":
                target.write(value)
            elif phase == "progress":
                print(int(value), flush=True)
            elif phase == "error":
                print("!" + value, flush=True)
                return 1
            elif phase == "done":
                target.flush()
                print(json.dumps(value, separators=(",", ":")), flush=True)
                return 0
    return 1


if __name__ == "__main__":
    try:
        raise SystemExit(run())
    except Exception:
        raise SystemExit(1) from None
