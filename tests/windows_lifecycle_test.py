"""Offline scheduler tests. No Modal API, Windows VM or credentials required."""
import unittest
from pathlib import Path
from datetime import datetime, timezone
from types import SimpleNamespace
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "remote"))
from windows_lifecycle import allocated, window_times, QUEUE_SECONDS


def stamp(seconds):
    return datetime.fromtimestamp(seconds, tz=timezone.utc)


def state(value, since=1000, end=None):
    return SimpleNamespace(
        state=SimpleNamespace(value=value),
        since=stamp(since),
        deadline=stamp(end) if end else None,
        is_running=value in ("starting", "ready", "terminating"),
    )


class SchedulerTest(unittest.TestCase):
    def setUp(self):
        self.now = 1000
        self.messages = []
        self.probes = 0

    def advance(self, step):
        self.now += step

    def run_queue(self, get, stopped=lambda: False):
        def probe():
            self.probes += 1
            return get()
        return allocated(
            SimpleNamespace(status=probe), 1000, stopped,
            lambda: self.messages.append(self.now),
            now=lambda: self.now, sleep=self.advance,
        )

    def test_slow_region_retains_assigned_minutes(self):
        def observe():
            if self.now < 1200:
                return state("created")
            if self.now < 1216:
                return state("scheduled", 1200)
            if self.now < 1220:
                return state("starting", 1216)
            return state("ready", 1219, 1936)
        ready = self.run_queue(observe)
        self.assertEqual(self.now, 1220)
        self.assertEqual(self.messages, [1200])
        self.assertEqual(window_times(ready, 720, 1000, lambda: self.now), (1216, 1936))

    def test_cancelled_before_assignment_or_during_ready_probe(self):
        self.assertIsNone(self.run_queue(lambda: state("created"), lambda: self.now >= 1050))
        self.assertEqual(self.now, 1050)
        self.assertEqual(self.messages, [])
        cancelled = False

        def observe():
            nonlocal cancelled
            cancelled = True
            return state("ready")
        self.assertIsNone(self.run_queue(observe, lambda: cancelled))

    def test_stalled_or_terminated_sandbox_does_not_receive_a_payload(self):
        self.assertIsNone(self.run_queue(lambda: state("terminated")))
        self.assertEqual(self.probes, 1)
        self.assertIsNone(self.run_queue(lambda: state("scheduled")))
        self.assertEqual(self.now, 1000 + QUEUE_SECONDS)
        self.assertEqual(self.messages, [1000])

    def test_provider_expiry_is_bounded_even_if_its_clock_is_ahead(self):
        now = lambda: 1070
        self.assertEqual(window_times(state("ready", 1053), 720, 1000, now), (1053, 1773))
        self.assertEqual(window_times(state("ready", 1088, 9999), 720, 1000, now), (1070, 1790))
        with self.assertRaises(TimeoutError):
            window_times(state("ready", 1005, 1070), 720, 1000, now)


if __name__ == "__main__":
    unittest.main()
