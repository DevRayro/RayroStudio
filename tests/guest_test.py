"""Offline Studio package tests. No account, payment or Roblox connection."""
import base64
import io
import zipfile
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "remote"))
from guest import files, MAX_MASKS, packet

LUAU = os.environ.get("LUAU_BIN") or shutil.which("luau")


def row(number):
    # A placeholder with the binary header, not a valid or distributable model.
    data = b"<roblox!\x89\xff\r\n\x1a\n" + bytes([number]) * 42
    return dict(name=f'Nom "été" {number}', description="Aucun code soumis\nà l’éditeur.",
                mesh="12345", image=str(300 + number), file=base64.b64encode(data).decode())


def start(count, prepared=True):
    return dict(**row(1), prepared=prepared, session="0" * 32,
                additional=[row(n) for n in range(2, count + 1)])


class PackageTest(unittest.TestCase):
    def test_archive_has_only_predefined_files(self):
        data = files(start(MAX_MASKS), 24 * 60)
        with zipfile.ZipFile(io.BytesIO(packet(data))) as archive:
            contents = ["surface.py", "studio_view.py", "keyboard.xrm"]
            self.assertEqual(sorted(archive.namelist()), sorted([*data, *contents]))
            self.assertIsNone(archive.testzip())
            self.assertEqual(json.loads(archive.read("session.json"))["seconds"], 24 * 60)
            for name in data:
                self.assertEqual(archive.read(name), data[name])
            for script in contents:
                self.assertEqual(archive.read(script), (ROOT / "remote" / script).read_bytes())
        for unsafe in ("other", "../session.json", "Masque-07.rbxm", "Masque.rbxm\n", "studio_view.py"):
            with self.assertRaises(ValueError):
                packet({unsafe: b"bad"})

    def test_isolation_and_filenames(self):
        data = start(MAX_MASKS)
        packet = files(data)
        settings = json.loads(packet["session.json"])
        self.assertEqual(len(settings["names"]), MAX_MASKS)
        for i in range(1, MAX_MASKS + 1):
            filename = "Masque.rbxm" if i == 1 else f"Masque-{i:02d}.rbxm"
            self.assertEqual(packet[filename], base64.b64decode(row(i)["file"]))
            self.assertEqual(settings["names"][i - 1], row(i)["name"])
            self.assertEqual(settings["descriptions"][i - 1], row(i)["description"])
        for name in ["select.luau", "Rayro.lua"]:
            self.assertNotIn(b"%%", packet[name])
            self.assertNotIn("été".encode(), packet[name])
            self.assertNotIn(b"Aucun code", packet[name])
        self.assertIn(b"if false then", files(start(1, False))["Rayro.lua"])

    def test_reject_invalid_or_duplicate_files(self):
        for inval in [
            start(MAX_MASKS + 1), start(2, False), dict(start(2), additional=[row(1)]),
            dict(start(1), session="x"), dict(start(1), file="a" * 100),
            dict(start(1), additional=[dict(row(3), mesh="bad")]),
            dict(start(1), additional=[dict(row(3), image="12\n")]),
            dict(start(1), additional=[dict(row(3), description="bad\0")]),
            dict(start(1), additional=[False]), dict(start(1), additional={}),
        ]:
            with self.assertRaises((ValueError, KeyError)):
                files(inval)

    def test_isolated_progress_signal(self):
        origin="https://studio-owner.tests.workers.dev"
        value=dict(start(2),progress="k"*43)
        for obj,target in [(value,origin+"/extra"),(value,None),(dict(value,progress="constant"),origin),
                           (dict(start(1),progress="k"*43),origin),(value,"https://outside.test")]:
            with self.assertRaises(ValueError):
                files(obj,origin=target)
        for name,blob in files(value,origin=origin).items():
            self.assertEqual(b"k"*43 in blob, name == "Rayro.lua")
            self.assertEqual(origin.encode() in blob, name == "Rayro.lua")

    @unittest.skipUnless(LUAU, "Set LUAU_BIN to run the toolbar checks with Luau")
    def test_generated_luau(self):
        wrapper = (ROOT / "tests" / "plugin-mock.luau").read_text()
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "check.luau"
            cases=[(1,False,"none"),(1,True,"none")]+[(6,True,s) for s in ("none","active","denied","bad","switch")]
            for n, prepared, signal in cases:
                params=start(n, prepared)
                if signal!="none":
                    params["progress"]="k"*43
                package = files(params,origin="https://studio-owner.tests.workers.dev")
                text = wrapper.replace("%%COUNT%%", str(n)).replace("%%SEND%%", str(prepared).lower())
                text = text.replace("%%SIGNAL%%",signal)
                text = text.replace("%%CLI%%", package["select.luau"].decode())
                for dock in ("true", "false"):
                    source = text.replace("%%TOOLBAR%%", package["Rayro.lua"].decode())
                    for changed in ("true", "false"):
                        path.write_text(source.replace("%%DOCK%%",dock).replace("%%CHANGE%%",changed))
                        subprocess.run([LUAU, path], check=True, stdout=subprocess.DEVNULL, timeout=10)


if __name__ == "__main__":
    unittest.main()
