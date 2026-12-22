"""Write only a job's media to the transient render sandbox. No auth material."""
import io
import json
from zipfile import ZipFile


def package(ticket, files, seconds):
    stream = io.BytesIO()
    with ZipFile(stream, "w") as archive:
        names = []
        for i, (key, (mime, data)) in enumerate(files.items()):
            names.append((key, mime))
            archive.writestr(str(i), data)
        archive.writestr("plan", json.dumps({
            "files": names, "ticket": ticket, "seconds": seconds
        }, separators=(",", ":")))
    return stream.getvalue()



class Stopped(Exception):
    pass


class Job:
    """One opaque capability for one render. No browser cookie or Roblox key."""
    def __init__(self, command):
        self.base = command["origin"]
        self.endpoint = self.base + "/api/render-task?job=" + command["session"]
        self.auth = "Bearer " + command["token"]
        self.deadline = command["expires"]

    def call(self, operation, value=None, stream=False):
        import time
        from urllib.error import HTTPError, URLError
        from urllib.request import HTTPRedirectHandler, Request, build_opener

        class NoRedirect(HTTPRedirectHandler):
            def redirect_request(self, *args):
                return None

        headers = {"Authorization": self.auth, "Origin": self.base, "X-Rayro": "studio",
                   "User-Agent": "Rayro-Export/1"}
        data = value
        if data is not None:
            if isinstance(data, bytes):
                headers["Content-Type"] = "application/octet-stream"
            else:
                data = json.dumps(data).encode()
                headers["Content-Type"] = "application/json"
        request = Request(self.endpoint + "&" + operation, headers=headers, data=data)
        opener = build_opener(NoRedirect)
        for attempt in range(3):
            if time.time() >= self.deadline - 1:
                raise TimeoutError()
            try:
                with opener.open(request, timeout=16) as response:
                    limit = 12_000_000 if stream else 1_850_000
                    body = response.read(limit + 1)
                    if len(body) > limit:
                        raise ValueError("size")
                    if stream:
                        return response.headers.get_content_type(), body
                    obj = json.loads(body)
                    if obj.get("stop"):
                        raise Stopped()
                    return obj
            except HTTPError as exc:
                if exc.code in (401, 410):
                    raise Stopped() from None
                if exc.code < 500 or attempt == 2:
                    raise
            except (TimeoutError, URLError, OSError):
                if attempt == 2:
                    raise
            time.sleep(.5 + attempt)

    def inputs(self):
        from concurrent.futures import ThreadPoolExecutor
        import time
        doc = self.call("get=manifest")
        names = doc["inputs"]
        if not 1 <= len(names) <= 120 or len(set(names)) != len(names):
            raise ValueError("inputs")
        files, total = {}, 0
        with ThreadPoolExecutor(max_workers=4) as pool:
            for start in range(0, len(names), 4):
                stop = min(start + 4, len(names))
                block = pool.map(lambda i: self.call("get=input&index=" + str(i), stream=True), range(start, stop))
                for i, (mime, data) in enumerate(block, start):
                    total += len(data)
                    if total > 80_000_000:
                        raise ValueError("size")
                    files[names[i]] = (mime, data)
                self.call("send=progress", {"value": 2 + 5 * stop // len(names)})
        if time.time() > self.deadline - 72:
            raise TimeoutError()
        return package(doc["ticket"], files, int(self.deadline - time.time() - 54))


def coordinator(app, command):
    import hashlib
    import modal
    import os
    import time
    job = Job(command)
    box = None
    status = "inputs"
    try:
        try:
            media = job.inputs()
            status = "engine"
            job.call("send=progress", {"value": 8})
            available = int(job.deadline - time.time())
            if available < 65:
                raise TimeoutError()
            # No volumes, no published ports, no outbound network access, no
            # identity, and a hard lifetime even if this coordinator crashes.
            box = modal.Sandbox.create(
                app=app, name="render-" + command["session"],
                image=modal.Image.from_id(os.environ["RAYRO_IMAGE"]),
                cpu=(3, 3), memory=(4096, 4096), region="eu", block_network=True,
                timeout=min(420, available - 22), include_oidc_identity_token=False)
            box.filesystem.write_bytes(media, "/tmp/movie.zip")
            del media
            job.call("send=progress", {"value": 9})
            proc = box.exec("python", "/opt/engine/movie_render.py")
            result = None
            for line in proc.stdout:
                line = line.strip()
                if line.isdigit() and 10 <= int(line) <= 93:
                    job.call("send=progress", {"value": int(line)})
                elif line.startswith("!") and line[1:] in ("engine", "media", "encoding", "size", "timeout", "audio"):
                    status = line[1:]
                elif line.startswith("{") and len(line) < 200:
                    result = json.loads(line)
            if proc.wait() or not result or not 1 <= result["size"] <= 32_000_000:
                raise ValueError("render")
            status = "transfer"
            video = box.filesystem.read_bytes("/tmp/output.mp4")
            if len(video) != result["size"] or hashlib.sha256(video).hexdigest() != result["sha"]:
                raise ValueError("transfer")
        finally:
            if box:
                box.terminate(wait=True)
        for i in range(0, len(video), 700_000):
            job.call("send=part&index=" + str(i // 700_000), video[i:i + 700_000])
        job.call("send=finish", result)
        return
    except Stopped:
        status = "stopped"
    except TimeoutError:
        status = "timeout"
    except Exception:
        pass
    try:
        # Never put remote exception text, URLs or media into the status channel.
        job.call("send=error", {"error": status})
    except Exception:
        pass
