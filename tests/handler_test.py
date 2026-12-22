"""The system passes the browser return directly to the installed application."""
from pathlib import Path
import json
import sys
import unittest

REMOTE = Path(__file__).resolve().parents[1] / "remote"
sys.path.insert(0, str(REMOTE))
from system_handler import entry, preferences, ROOT, DESKTOP, SCHEME


class HandlerTest(unittest.TestCase):
    def test_only_the_expected_roblox_application(self):
        path = ROOT / "version-0123456789abcdef" / "RobloxStudioBeta.exe"
        fields = dict(line.split("=", 1) for line in entry(path).splitlines()[1:])
        self.assertEqual(fields["Exec"].split(), ["/opt/wine-stable/bin/wine", str(path), "%u"])
        self.assertEqual(fields["Path"], str(path.parent))
        self.assertEqual(fields["MimeType"], "x-scheme-handler/roblox-studio-auth;")
        self.assertEqual(fields["Terminal"], "false")
        self.assertEqual(preferences().count(f"{SCHEME}={DESKTOP};"), 2)
        for path in [path.parent / "other.exe", path.parent / ".." / path.name,
                     ROOT / "version-0000000000000000 %u" / path.name,
                     ROOT / "version-0000000000000000\nExec=other" / path.name,
                     Path("/tmp") / path.parent.name / path.name]:
            with self.assertRaises(ValueError):
                entry(path)

    def test_firefox_only_declares_the_studio_return(self):
        cfg = json.loads((REMOTE / "firefox.json").read_text())["policies"]
        self.assertEqual(cfg["Handlers"], {"schemes": {
            "roblox-studio-auth": {"action": "useSystemDefault", "ask": False}
        }})
        self.assertNotIn("AutoLaunchProtocolsFromOrigins", cfg)
        self.assertEqual(cfg["PrivateBrowsingModeAvailability"], 2)
        self.assertFalse(cfg["PasswordManagerEnabled"])


if __name__ == "__main__":
    unittest.main()
