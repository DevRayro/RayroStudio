"""Pure geometry and command rules for an application-only remote view."""
from dataclasses import dataclass
import re


@dataclass(frozen=True)
class Window:
    id: int
    owner: str
    x: int
    y: int
    w: int
    h: int
    caption: int = 0

    @property
    def box(self):
        return self.x, self.y, self.x + self.w, self.y + self.h

    def inside(self, x, y):
        return self.x <= x < self.x + self.w and self.y <= y < self.y + self.h


@dataclass(frozen=True)
class View:
    """Bottom to top. Any non-approved foreground window hides the whole view."""
    stack: tuple[Window, ...]
    front: int
    browser: bool = False

    @property
    def active(self):
        return next((w for w in self.stack if w.id == self.front), None)

    @property
    def owners(self):
        active = self.active
        if not active:
            return set()
        if active.owner == "studio":
            return {"studio"}
        if self.browser and active.owner in ("browser", "keyboard"):
            return {"browser", "keyboard"}
        return set()

    @property
    def mask(self):
        if self.owners != {"studio"}:
            return 0
        found = [w.caption for w in self.stack if w.owner == "studio" and w.caption]
        return found[0] if len(found) == 1 else 0

    @property
    def area(self):
        owners = self.owners
        allowed = [w for w in self.stack if w.owner in owners]
        if not allowed:
            return None
        return (min(w.x for w in allowed), min(w.y for w in allowed),
                max(w.x + w.w for w in allowed), max(w.y + w.h for w in allowed))

    @property
    def panel(self):
        window = self.active
        area = self.area
        if window and window.w >= 56 and window.h >= 32 and area:
            return [window.x - area[0], window.y - area[1], window.w, window.h]
        return None

    def target(self, x, y):
        area = self.area
        if not area or x < 0 or y < 0 or x >= area[2] - area[0] or y >= area[3] - area[1]:
            return None
        x += area[0]
        y += area[1]
        for window in reversed(self.stack):
            if window.inside(x, y):
                if window.owner in self.owners:
                    return x, y, window.id
                break
        return None

    @property
    def keypad(self):
        area = self.area
        if not area or "keyboard" not in self.owners:
            return None
        matches = [w for w in self.stack if w.owner == "keyboard"]
        if len(matches) != 1:
            return None
        w = matches[0]
        return [w.x-area[0], w.y-area[1], w.w, w.h]

    def key_target(self, x, y):
        if not self.keypad:
            return None
        target = self.target(x, y)
        if target and any(w.id == target[2] and w.owner == "keyboard" for w in self.stack):
            return target
        return None


KEYS = {"next": "Tab", "back": "shift+Tab", "enter": "Return",
        "escape": "Escape", "up": "Up", "down": "Down", "clear": "ctrl+a BackSpace"}
BUTTONS = {"tap": 1, "keytap": 1, "menu": 3, "wheelUp": 4, "wheelDown": 5}


def command(text, generation, count):
    if not isinstance(text, str) or not text.isascii() or len(text) > 80:
        return None
    if text in ("view", "open", "focus", "browser", "keyboard"):
        return (text,)
    if not generation or not text.startswith("@" + str(generation) + " "):
        return None
    action = text.split(" ", 1)[1]
    if action in KEYS:
        return (action,)
    match = re.fullmatch(r"(tap|keytap|wheelDown|wheelUp|menu) ([0-9]{1,4}) ([0-9]{1,4})", action)
    if match:
        return match[1], int(match[2]), int(match[3])
    match = re.fullmatch(r"(name|description)(?: ([1-6]))?", action)
    if match:
        number = int(match[2] or (1 if count == 1 else 0))
        if 1 <= number <= count:
            return match[1], number
    return None


def caption(text, count):
    """Only public panel captions can identify a mask. No text leaves the guest."""
    if not (isinstance(text, bytes) and 1 <= count <= 6):
        return 0
    for i in range(1, count + 1):
        if text in (f"Rayro · Mask {i} / {count}".encode(), f"Rayro · Masque {i} / {count}".encode()):
            return i
    return 0
