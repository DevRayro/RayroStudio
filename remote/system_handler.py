"""Private desktop entry for Roblox Studio's own browser return.

This module only writes static configuration during the clean image build.
The browser passes a single URI directly to Roblox Studio via GIO. No Rayro
script, web service or shell receives, parses, stores or relays the URI.
"""
from pathlib import Path
import re
import subprocess as sp

SCHEME = "x-scheme-handler/roblox-studio-auth"
DESKTOP = "rayro-studio.desktop"
ROOT = Path("/home/studio/.wine/drive_c/users/studio/AppData/Local/Roblox/Versions")


def entry(exe):
    exe = Path(exe)
    if (exe.parent.parent != ROOT or not re.fullmatch("version-[0-9a-f]{16}", exe.parent.name)
            or exe.name != "RobloxStudioBeta.exe"):
        raise ValueError("Invalid application path")
    return (
        "[Desktop Entry]\n"
        "Name=Roblox Studio\n"
        "Type=Application\n"
        "NoDisplay=true\n"
        "Terminal=false\n"
        f"Path={exe.parent}\n"
        f"Exec=/opt/wine-stable/bin/wine {exe} %u\n"
        f"MimeType={SCHEME};\n"
    )


def preferences():
    item = f"{SCHEME}={DESKTOP};\n"
    return "[Default Applications]\n" + item + "\n[Added Associations]\n" + item


def register(exe):
    home = Path.home()
    if home != Path("/home/studio") or not exe.is_file():
        raise ValueError("Invalid Studio installation")
    apps = home / ".local/share/applications"
    pref = home / ".config/mimeapps.list"
    apps.mkdir(parents=True, exist_ok=True)
    pref.parent.mkdir(parents=True, exist_ok=True)
    (apps / DESKTOP).write_text(entry(exe))
    pref.write_text(preferences())
    sp.run(["desktop-file-validate", str(apps / DESKTOP)], check=True, timeout=6)
    sp.run(["update-desktop-database", str(apps)], check=True, timeout=6)
    result = sp.run(["gio", "mime", SCHEME], capture_output=True, check=True, timeout=6, text=True)
    if not result.stdout.splitlines()[0].endswith(DESKTOP):
        raise RuntimeError("Browser return unavailable")
