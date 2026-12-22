"""Application-only Studio and opt-in Firefox view for a single disposable Linux container."""
import asyncio
import hashlib
import io
import json
import logging
import os
from pathlib import Path
import secrets
import shutil
import subprocess as sp
import sys
import time

from PIL import Image, ImageDraw
from Xlib import X, Xatom, display
from Xlib.ext import res, xtest
from websockets.asyncio.server import serve

from bootstrap import HOME, DRIVE, ROBLOX, DROP, CACHE, initialize, is_version, process
from surface import Window, View, command, caption, KEYS, BUTTONS

# Neither input, output nor headers should ever be logged.
logging.disable(logging.CRITICAL)
CLOCK = time.monotonic
BROWSER = "/usr/lib/firefox-esr/firefox-esr"
KEYBOARD = "/usr/bin/xvkbd"
WINE = "/opt/wine-stable/lib/wine/x86_64-unix/wine-preloader"
FOLDER = DRIVE / "Rayro"


def tool(*args, timeout=1.6):
    return sp.run(args, stdin=sp.DEVNULL, stdout=sp.DEVNULL, stderr=sp.DEVNULL, timeout=timeout).returncode == 0


def read_config():
    import zipfile
    with zipfile.ZipFile(DROP / "session.zip") as packet:
        cfg = json.loads(packet.read("session.json"))
        if not (1 <= len(cfg["names"]) <= 6 and len(cfg["names"]) == len(cfg["descriptions"])
                and type(cfg["seconds"]) is int and cfg["seconds"] in range(60, 24 * 60 + 1, 60)):
            raise ValueError("Invalid session")
        FOLDER.mkdir(mode=0o700, exist_ok=False)
        (HOME / "keyboard.xrm").write_bytes(packet.read("keyboard.xrm"))
        docs = DRIVE / "users/studio/Documents"
        docs.mkdir(parents=True, exist_ok=True)
        plugins = ROBLOX / "Plugins"
        plugins.mkdir(exist_ok=True)
        (plugins / "Rayro.lua").write_bytes(packet.read("Rayro.lua"))
        for name in ("atelier.rbxlx", "select.luau"):
            (FOLDER / name).write_bytes(packet.read(name))
        for i in range(1, len(cfg["names"]) + 1):
            name = "Masque.rbxm" if i == 1 else f"Masque-{i:02d}.rbxm"
            (FOLDER / name).write_bytes(packet.read(name))
            shutil.copyfile(FOLDER / name, docs / name)
    (DROP / "session.zip").unlink()
    return cfg


def verified():
    data = json.loads(CACHE.read_text())
    version = data["version"]
    if not is_version(version):
        raise ValueError("Studio release")
    exe = ROBLOX / "Versions" / version / "RobloxStudioBeta.exe"
    with exe.open("rb") as f:
        digest = hashlib.file_digest(f, "sha256").hexdigest()
    if digest != data["sha256"]:
        raise ValueError("Unexpected Studio binary")
    return exe


class Surface:
    def __init__(self, cfg, exe):
        self.cfg = cfg
        self.count = len(cfg["names"])
        self.exe = exe
        self.clients = []
        self.keyboard = None
        self.browser_until = 0
        self.generation = secrets.randbelow(900_000_000) + 1
        self.last = self.previous = None
        self.last_action = self.last_paste = self.last_open = -100.
        self.launch()
        self.display = display.Display()
        self.root = self.display.screen().root
        self.atoms = {name: self.display.intern_atom(name) for name in (
            "_NET_WM_PID", "_NET_WM_NAME", "UTF8_STRING", "_NET_ACTIVE_WINDOW", "_NET_CLIENT_LIST_STACKING",
        )}

    def launch(self):
        if CLOCK() - self.last_open < 20 or len(self.clients) >= 5:
            return False
        self.last_open = CLOCK()
        self.selected = False
        self.marker = FOLDER / f"status-{len(self.clients)+1}.log"
        self.clients.append(sp.Popen([
            "wine", str(self.exe), "--task", "RunScript",
            "--localPlaceFile", r"C:\Rayro\atelier.rbxlx",
            "--runScriptFile", r"C:\Rayro\select.luau",
            "--outputFile", "C:\\Rayro\\" + self.marker.name,
        ], cwd=self.exe.parent, stdin=sp.DEVNULL, stderr=sp.DEVNULL, stdout=sp.DEVNULL))
        return True

    def marked(self):
        if not self.selected:
            try:
                with self.marker.open("rb") as source:
                    self.selected = b"RAYRO_FACE_SELECTED" in source.read(256_000)
            except OSError:
                pass
        return self.selected

    def prop(self, handle, key, kind):
        data = handle.get_full_property(self.atoms[key], kind)
        return data.value if data else ()

    def local_client(self, win):
        response = self.display.res_query_client_ids([
            {"client": win.id, "mask": res.LocalClientPIDMask}
        ])
        if len(response.ids) == 1 and len(response.ids[0].value) == 1:
            return int(response.ids[0].value[0])
        return 0

    def owner(self, win):
        pid = self.prop(win, "_NET_WM_PID", Xatom.CARDINAL)
        # XVkbd does not publish WM_PID. In all cases take the connection's
        # actual local identity from XRes, never trust the window's PID alone.
        local = self.local_client(win)
        if not local or (len(pid) and (len(pid) != 1 or int(pid[0]) != local)):
            return "", 0
        pid = local
        try:
            path = os.readlink(f"/proc/{pid}/exe")
        except OSError:
            return "", 0
        classes = win.get_wm_class() or ()
        if path == WINE and "robloxstudiobeta.exe" in classes and any(
                p.pid == pid and p.poll() is None for p in self.clients):
            # The panel can also be the only indication of success when
            # one mask was opened with Plugins instead of the CLI.
            number = 0
            result = win.get_property(self.atoms["_NET_WM_NAME"], self.atoms["UTF8_STRING"], 0, 10)
            if result and result.bytes_after == 0:
                number = caption(result.value, self.count)
            return "studio", number
        if path == BROWSER and "firefox-esr" in classes:
            return "browser", 0
        if path == KEYBOARD and self.keyboard and self.keyboard.pid == pid and self.keyboard.poll() is None:
            return "keyboard", 0
        return "", 0

    def snapshot(self):
        # Window identity, stacking and geometry define the input generation.
        # Unknown and overlapping windows must occlude the underlying application.
        try:
            active = self.prop(self.root, "_NET_ACTIVE_WINDOW", Xatom.WINDOW)
            front = int(active[0]) if len(active) else 0
            managed, windows = {}, []
            for wid in self.prop(self.root, "_NET_CLIENT_LIST_STACKING", Xatom.WINDOW):
                win = self.display.create_resource_object("window", int(wid))
                parent = win.query_tree().parent
                managed[parent.id if parent.id != self.root.id else win.id] = win
            for outer in self.root.query_tree().children:
                if outer.get_attributes().map_state != X.IsViewable:
                    continue
                client = managed.get(outer.id, outer)
                attrs = client.get_attributes()
                if attrs.map_state != X.IsViewable or attrs.win_class != X.InputOutput:
                    continue
                geo = client.get_geometry()
                origin = self.root.translate_coords(client, 0, 0)
                x, y = max(0, origin.x), max(0, origin.y)
                right, bottom = min(1280, origin.x + geo.width), min(768, origin.y + geo.height)
                if right - x <= 1 or bottom - y <= 1:
                    continue
                who, number = self.owner(client)
                windows.append(Window(client.id, who, x, y, right - x, bottom - y, number))
            return View(tuple(windows), front, self.browser_until > CLOCK())
        except Exception:
            return View((), 0)

    def pixels(self, view):
        area = view.area
        if not area:
            return None
        x, y, r, b = area
        if r - x < 60 or b - y < 32:
            return None
        owners = view.owners
        picture = self.root.get_image(x, y, r-x, b-y, X.ZPixmap, 0xFFFFFFFF)
        if not picture or view != self.snapshot():
            return None
        canvas = Image.frombytes("RGB", (r-x, b-y), picture.data, "raw", "BGRX")
        visible = Image.new("1", canvas.size, 0)
        draw = ImageDraw.Draw(visible)
        for w in view.stack:
            draw.rectangle((w.x-x, w.y-y, w.x+w.w-x-1, w.y+w.h-y-1), fill=int(w.owner in owners))
        output = io.BytesIO()
        Image.composite(canvas, Image.new("RGB", canvas.size, (16,18,22)), visible).save(
            output, "JPEG", quality=78)
        return output.getvalue()


    def hide_keyboard(self):
        if self.keyboard is not None:
            if self.keyboard.poll() is None:
                self.keyboard.terminate()
                try:
                    self.keyboard.wait(timeout=1)
                except sp.TimeoutExpired:
                    self.keyboard.kill()
            self.keyboard = None
            self.resize_browser(False)

    def resize_browser(self, typing):
        # A narrow, real browser viewport makes the sign-in page responsive.
        # Keep the OS keyboard *outside* its content so fields stay visible.
        windows = [w for w in self.snapshot().stack
                   if w.owner == "browser" and w.w >= 510 and w.h >= 390]
        if not windows:
            return
        target = max(windows, key=lambda w: w.w * w.h)
        args = ["wmctrl", "-i", "-r", str(target.id)]
        if target.w > 800:
            tool(*args, "-b", "remove,maximized_vert,maximized_horz")
            time.sleep(.045)
        tool(*args, "-e", "0,338,0,600," + ("462" if typing else "764"))

    def focus(self, who):
        target = next((w for w in reversed(self.snapshot().stack) if w.owner == who), None)
        if target is not None:
            tool("xdotool", "windowactivate", str(target.id))
            return True
        return False

    def wine_pointer(self, child, view):
        # Wine's input-only cursor surface can sit above the active client.
        # It has no application pixels or WM_PID. Resolve its owner from the
        # X server itself, restricted to this prefix's Wine cursor process.
        if view.owners != {"studio"} or not child:
            return False
        attrs = child.get_attributes()
        if attrs.win_class != X.InputOnly or not attrs.override_redirect:
            return False
        rect = child.get_geometry()
        if (rect.x, rect.y, rect.width, rect.height) != (0, 0, 1280, 768):
            return False
        try:
            proc = Path("/proc") / str(self.local_client(child))
            return os.readlink(proc / "exe") == WINE and (proc / "comm").read_text().strip() == "explorer.exe"
        except Exception:
            return False

    def input(self, payload):
        parsed = command(payload, self.generation, self.count)
        if not parsed:
            return False
        key = parsed[0]
        if key == "view":
            return True
        if key == "focus":
            self.browser_until = 0
            self.hide_keyboard()
            return self.focus("studio")
        if key == "open":
            self.browser_until = 0
            self.hide_keyboard()
            return self.launch()
        if key == "browser":
            if self.focus("browser"):
                self.browser_until = CLOCK() + 240
                self.resize_browser(False)
                return True
            return False
        view = self.snapshot()
        if not view.area or self.last != view:
            return False
        if key == "keyboard":
            if not view.browser or not view.active or view.active.owner not in ("keyboard","browser"):
                return False
            if self.keyboard and self.keyboard.poll() is None:
                self.hide_keyboard()
                return self.focus("browser")
            self.resize_browser(True)
            self.keyboard = process("env", "XENVIRONMENT=" + str(HOME / "keyboard.xrm"),
                                    KEYBOARD, "-secure", "-compact", "-no-repeat",
                                    "-geometry", "600x300+338+466")
            return True
        if CLOCK() - self.last_action < .08:
            return False
        self.last_action = CLOCK()
        if key in KEYS:
            return tool("xdotool", "key", *KEYS[key].split())
        if key in ("name", "description"):
            number = parsed[1]
            if (not view.active or view.active.owner != "studio" or
                    (view.mask and view.mask != number) or
                    (not view.mask and not self.marked()) or CLOCK() - self.last_paste < .5):
                return False
            self.last_paste = CLOCK()
            value = self.cfg[key + "s"][number-1]
            if not value:
                return False
            # One selected, pre-verified field only. Never read a clipboard.
            clip = sp.Popen(["xclip", "-selection", "clipboard", "-quiet", "-in"],
                            stdin=sp.PIPE, stdout=sp.DEVNULL, stderr=sp.DEVNULL)
            try:
                clip.stdin.write(value.encode())
                clip.stdin.close()
                time.sleep(.06)
                if view != self.snapshot():
                    return False
                ok = tool("xdotool", "key", "ctrl+a", "ctrl+v")
                time.sleep(.2)
                return ok
            finally:
                if clip.poll() is None:
                    clip.terminate()
                    clip.wait(timeout=1)
        if key not in BUTTONS:
            return False
        target = (view.key_target if key == "keytap" else view.target)(*parsed[1:])
        if not target:
            return False
        x, y, wid = target
        xtest.fake_input(self.display, X.MotionNotify, x=x, y=y)
        self.display.sync()
        time.sleep(.022)
        if view != self.snapshot():
            return False
        point = self.root.query_pointer()
        if (point.root_x, point.root_y) != (x, y):
            return False
        # The top-level window under the pointer must still contain the
        # approved client. Reject an unknown decoration or a transient popup.
        parent = self.display.create_resource_object("window", wid).query_tree().parent
        if not point.child or (point.child.id not in (wid, parent.id) and not self.wine_pointer(point.child, view)):
            return False
        xtest.fake_input(self.display, X.ButtonPress, detail=BUTTONS[key])
        xtest.fake_input(self.display, X.ButtonRelease, detail=BUTTONS[key])
        self.display.sync()
        return True

    def frame(self, stale):
        if self.keyboard and self.browser_until <= CLOCK():
            self.hide_keyboard()
        current = self.snapshot()
        data = self.pixels(current)
        view = current if data else None
        if self.last != view:
            self.generation += 1
        self.last = view
        if not view:
            state = "signin" if current.active and current.active.owner == "browser" else (
                "waiting" if any(w.owner == "studio" for w in current.stack) else "starting")
        elif current.active.owner in ("browser", "keyboard"):
            state = "browser"
        elif current.mask or self.marked():
            state = "ready"
        else:
            state = "visible"
        updated = bool(data) and (stale or self.previous != (self.generation, data))
        self.previous = (self.generation, data) if data else None
        return json.dumps({"state": state, "image": updated, "context": self.generation if data else 0,
                           "panel": view.panel if view else None, "stale": stale,
                           "keypad": view.keypad if view else None,
                           "keyboard": bool(view and state == "browser" and
                                           any(w.owner == "keyboard" for w in view.stack)),
                           "mask": current.mask if view else 0}), data if updated else None


class Application:
    def __init__(self, cfg, exe):
        self.owner = cfg["session"]
        self.surface = Surface(cfg, exe)
        self.end = CLOCK() + cfg["seconds"]
        self.viewer = None
        self.last_seen = CLOCK()

    def authorize(self, connection, request):
        try:
            from_provider = json.loads(request.headers["X-Verified-User-Data"])
            if from_provider != {"rayro": self.owner} or self.end <= CLOCK():
                return connection.respond(403, "")
        except Exception:
            return connection.respond(403, "")
        if request.path == "/health":
            return connection.respond(200, "OK")
        if request.path != "/studio":
            return connection.respond(404, "")
        return None

    async def stream(self, ws):
        if self.viewer:
            await ws.close(1008, "busy")
            return
        self.viewer = ws
        view = self.surface
        view.previous = view.last = None
        try:
            while CLOCK() < self.end:
                payload = await asyncio.wait_for(ws.recv(), timeout=14)
                if not isinstance(payload, str):
                    return
                self.last_seen = CLOCK()
                accepted = view.input(payload)
                if payload != "view":
                    await asyncio.sleep(.088)
                status, image = view.frame(not accepted)
                await asyncio.wait_for(ws.send(status), timeout=6)
                if image:
                    await asyncio.wait_for(ws.send(image), timeout=6)
        except Exception:
            # No input, image, URL or traceback in service logs.
            pass
        finally:
            self.viewer = None
            view.previous = view.last = None
            view.browser_until = 0
            view.hide_keyboard()

    async def run(self):
        async with serve(self.stream, "0.0.0.0", 8080, process_request=self.authorize,
                         compression=None, max_size=80, max_queue=2, close_timeout=1):
            print("Studio view ready", flush=True)
            while CLOCK() < self.end and CLOCK() - self.last_seen < 180 and not (DROP / "closed").exists():
                await asyncio.sleep(.34)
            self.end = 0
            if self.viewer:
                await self.viewer.close(1000)
            self.surface.hide_keyboard()


if __name__ == "__main__":
    try:
        display_server, manager = globals().get("display_pair") or initialize()
        cfg = read_config()
        asyncio.run(Application(cfg, verified()).run())
        process("wineserver", "-k")
        manager.terminate()
        display_server.terminate()
    except Exception as exc:
        print("Studio problem", type(exc).__name__, flush=True)
        sys.exit(1)
