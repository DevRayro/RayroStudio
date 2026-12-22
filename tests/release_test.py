"""Private image renewal is independent of every interactive Studio session."""
import sys
import secrets
import base64
import time
import unittest
from unittest.mock import patch
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "remote"))
with patch.dict(sys.modules, {"modal": object()}):
    import release


class Memory(dict):
    def put(self, key, value, skip_if_exists=False):
        if skip_if_exists and key in self:
            return False
        self[key] = value
        return True


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        self.now = int(time.time())
        self.base = "im-linux"
        self.key = "installed:" + self.base
        self.version = "version-0123456789abcdef"
        self.row = dict(base=self.base, image="im-private", version=self.version,
                        files=19609, expires=self.now + release.LIFETIME)
        self.records = Memory({self.key: self.row.copy()})

    def test_expiry_and_cache(self):
        self.assertTrue(release.acceptable(self.row, self.base, self.version, self.now, True))
        with patch.object(release, "compile_image", side_effect=AssertionError):
            self.assertEqual(release.prepare(None, self.base, self.version, self.records), self.row)
        short = dict(self.row, expires=self.now + 3601)
        self.assertTrue(release.acceptable(short, self.base, self.version, self.now))
        self.assertFalse(release.acceptable(short, self.base, self.version, self.now, True))
        for change in (dict(base="other"), dict(version="other"), dict(image="bad\n"), dict(files=19),
                       dict(expires=self.now + 3600)):
            self.assertFalse(release.acceptable(dict(self.row, **change), self.base, self.version, self.now))

    def test_rebuild_keeps_active_release_and_avoids_parallel_upgrades(self):
        new = "version-9999999999999999"
        def build(*args):
            self.assertIsNone(release.prepare(None, self.base, new, self.records))
            self.assertEqual(self.records[self.key], self.row)
            return dict(self.row, version=new)

        with patch.object(release, "compile_image", side_effect=build) as builder:
            result = release.prepare(None, self.base, new, self.records)
            builder.assert_called_once()
            self.assertEqual(result["version"], new)
            self.assertEqual(self.records, {self.key: result})

    def test_long_absence_uses_only_the_current_verified_installation(self):
        key = secrets.token_bytes(32)
        code = release.receipt(dict(self.row, session="must-stay-private", file="texture.png"), key)
        raw = base64.urlsafe_b64decode(code)
        self.assertNotIn(b"must-stay-private", raw)
        self.assertNotIn(b"texture.png", raw)
        self.assertLessEqual(len(code), 640)
        eight_days = self.now + 8 * 86400
        store = Memory()
        recovered = release.recover(store, self.base, self.version, eight_days, code, key)
        self.assertEqual(recovered, self.row)
        self.assertEqual(store, self.records)
        # A newer build completes after the coordinator stored its receipt.
        fresh = dict(self.row, image="im-newer", expires=self.row["expires"] + 6000)
        store[self.key] = fresh
        self.assertEqual(release.recover(store, self.base, self.version, eight_days, code, key), fresh)
        for invalid in [None, "", 42, "a" * 999, code[:81], "?" + code[1:],
                        release.receipt(self.row, secrets.token_bytes(32)),
                        release.receipt(dict(self.row, version="different"), key),
                        release.receipt(dict(self.row, base="im-newbase"), key),
                        release.receipt(dict(self.row, expires=eight_days + 10), key),
                        release.receipt(dict(self.row, expires=eight_days + release.LIFETIME + 99), key)]:
            empty = Memory()
            self.assertEqual(release.recover(empty, self.base, self.version, eight_days, invalid, key), {})
            self.assertEqual(empty, {})
        self.assertEqual(release.recover(Memory(), self.base, self.version, self.row["expires"], code, key), {})

    def test_retry_only_transient_errors(self):
        self.records[self.key]["expires"] = self.now + 6000
        old = self.records[self.key].copy()
        with patch.object(release, "compile_image", side_effect=RuntimeError("Roblox signature not verified")) as builder:
            with self.assertRaises(RuntimeError):
                release.prepare(None, self.base, self.version, self.records)
            builder.assert_called_once()
            self.assertEqual(self.records, {self.key: old})
        with patch.object(release, "compile_image", side_effect=[RuntimeError("Incomplete installation"), self.row]) as builder:
            self.assertEqual(release.prepare(None, self.base, self.version, self.records), self.row)
            self.assertEqual(builder.call_count, 2)
            self.assertEqual(self.records, {self.key: self.row})


if __name__ == "__main__":
    unittest.main()
