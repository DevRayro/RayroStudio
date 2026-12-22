"""Build the private Linux runtime. No user files or keys are part of this image."""
from pathlib import Path
import modal

ROOT = Path(__file__).resolve().parent


def setup(commands):
    return "set -eu; " + "; ".join(line.strip() for line in commands.splitlines() if line.strip())


os_image = (modal.Image.from_registry("debian:trixie-slim", add_python="3.12")
    .env({"DEBIAN_FRONTEND":"noninteractive"})
    .run_commands(setup("""
        apt-get update -q
        apt-get install -y --no-install-recommends ca-certificates curl
        curl -fsS https://dl.winehq.org/wine-builds/winehq.key -o /usr/share/keyrings/winehq.asc
        echo "d965d646defe94b3dfba6d5b4406900ac6c81065428bf9d9303ad7a72ee8d1b8  /usr/share/keyrings/winehq.asc" | sha256sum -c
        echo 'deb [arch=amd64 signed-by=/usr/share/keyrings/winehq.asc] https://dl.winehq.org/wine-builds/debian/ trixie main' >/etc/apt/sources.list.d/winehq.list
        apt-get update -q
        apt-get install -y --no-install-recommends wine-stable-amd64 xvfb xauth xdotool x11-utils x11-xserver-utils wmctrl xdg-utils ca-certificates fonts-liberation fonts-dejavu-core fonts-noto-color-emoji libgl1-mesa-dri libglx-mesa0 mesa-vulkan-drivers libvulkan1 libgl1 libx11-6 libxss1 libdbus-1-3 libfreetype6 libfontconfig1 libgnutls30t64 libjpeg62-turbo libpng16-16t64 libxslt1.1 libxcursor1 libxi6 libxfixes3 libxinerama1 libxrandr2 libxrender1 libxxf86vm1 libxcomposite1 libglu1-mesa osslsigncode procps psmisc
        apt-get install -y --no-install-recommends dbus-x11 libdbus-glib-1-2 openbox firefox-esr python3-xlib python3-pil python3-websockets xclip x11-xkb-utils xdg-user-dirs xvkbd xfonts-base
        cd /tmp
        apt-get download wine-stable
        dpkg-deb -x wine-stable_*.deb /
        rm wine-stable_*.deb
        ln -sf /opt/wine-stable/bin/wine /usr/bin/wine
        ln -sf /opt/wine-stable/bin/wineserver /usr/bin/wineserver
        useradd -m -s /bin/bash studio
        mkdir -p /opt/atelier /usr/lib/firefox-esr/distribution
        /usr/bin/python3 -c 'from PIL import Image; import Xlib; import websockets.asyncio.server'
        wine --version
        rm -rf /var/lib/apt/lists/*
    """)))


def base():
    layers = os_image
    for name in ("bootstrap.py", "system_handler.py", "openbox.xml", "firefox.json"):
        layers = layers.add_local_file(ROOT / name, "/opt/atelier/" + name, copy=True)
    return layers.run_commands(setup("""
        apt-get update -q
        apt-get install -y --no-install-recommends desktop-file-utils libglib2.0-bin
        rm -rf /var/lib/apt/lists/*
        install -m 644 /opt/atelier/firefox.json /usr/lib/firefox-esr/distribution/policies.json
        chmod 755 /home/studio
        install -d -o studio -g studio -m 700 /home/studio/drop
    """))
