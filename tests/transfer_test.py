"""The Linux guest only receives media for the selected, active session."""
import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from urllib.error import URLError

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "remote"))
from guest_test import start
from transfer import allowed, receive

origin = "https://studio-owner.tests.workers.dev"
command = {"action": "start", "access": "h" * 43, "session": "0"*32}


class Reply(io.BytesIO):
    status = 200


class Client:
    def __init__(self, value):
        self.body = json.dumps(value).encode()
        self.requests = []
        self.failure = False

    def open(self, request, timeout):
        self.requests.append(request)
        if self.failure:
            self.failure = False
            raise URLError("temporary")
        return Reply(self.body if request.data is None else b"{}")


class TransferTest(unittest.TestCase):
    def test_only_a_signed_launch_chooses_a_supported_lifetime(self):
        for minutes in [None, -1, 0, "24", True, 12.0, 25, 50, {}, 6000]:
            self.assertFalse(allowed(dict(command, minutes=minutes)))
        for minutes in [1, 11, 12, 18, 24]:
            request = dict(command, minutes=minutes)
            self.assertTrue(allowed(request))
            packet = receive(request, origin, lambda: False, Client(dict(start(1), minutes=240)))
            self.assertEqual(json.loads(packet["session.json"])["seconds"], minutes * 60)
        packet = receive(command, origin, lambda: False, Client(start(1)))
        self.assertEqual(json.loads(packet["session.json"])["seconds"], 720)

    def test_receive_acknowledge_without_leaking_credentials(self):
        client = Client(start(6))
        packet = receive(command, origin, lambda: False, client)
        self.assertIn("Masque-06.rbxm", packet)
        self.assertEqual(["GET", "POST"], [r.get_method() for r in client.requests])
        for r in client.requests:
            self.assertEqual(r.full_url, origin + "/api/desktop/files?id=" + "0"*32)
            self.assertEqual(r.get_header("Authorization"), "Bearer " + command["access"])
        for blob in packet.values():
            self.assertNotIn(command["access"].encode(), blob)
            self.assertNotIn(origin.encode(), blob)

    def test_reject_spoofing_and_arbitrary_payload(self):
        client = Client(start(1))
        for bad in [origin+"/xxx", "https://site.test", origin+"?key=", origin+".attacker.test"]:
            with self.assertRaises(ValueError):
                receive(command, bad, lambda: False, client)
        for obj in [dict(command, action="stop"), dict(command, name="x"), dict(command, file="body"),
                    dict(command, access=None), dict(command, access="a"*42+"\n")]:
            self.assertFalse(allowed(obj))
        self.assertEqual(client.requests, [])
        with self.assertRaises(ValueError):
            receive(command, origin, lambda: False, Client(dict(start(1), session="1"*32)))

    @patch("time.sleep")
    def test_cancel_and_transient_errors(self, delay):
        client = Client(start(6))
        with self.assertRaises(TimeoutError):
            receive(command, origin, lambda: True, client)
        self.assertEqual(client.requests, [])
        client.failure = True
        files=receive(command, origin, lambda: False, client)
        self.assertEqual(len([f for f in files if f.endswith(".rbxm")]), 6)
        self.assertEqual(["GET", "GET", "POST"], [r.get_method() for r in client.requests])
        delay.assert_called_once()
