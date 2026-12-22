"""Session deadlines without external accounts."""
import unittest
from pathlib import Path
from datetime import datetime, timezone
from types import SimpleNamespace
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "remote"))
from runtime import window_times


def stamp(seconds):
    return datetime.fromtimestamp(seconds, tz=timezone.utc)


def state(value, since=1000, end=None):
    return SimpleNamespace(
        state=SimpleNamespace(value=value),
        since=stamp(since),
        deadline=stamp(end) if end else None,
        is_running=value in ("starting", "ready", "terminating"),
    )


class LifecycleTest(unittest.TestCase):
    def test_provider_expiry_is_bounded_even_if_its_clock_is_ahead(self):
        now = lambda: 1070
        self.assertEqual(window_times(state("ready", 1053), 720, 1000, now), (1053, 1773))
        self.assertEqual(window_times(state("ready", 1088, 9999), 720, 1000, now), (1070, 1790))
        with self.assertRaises(TimeoutError):
            window_times(state("ready", 1005, 1070), 720, 1000, now)


if __name__ == "__main__":
    unittest.main()
