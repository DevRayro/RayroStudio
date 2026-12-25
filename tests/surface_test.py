"""An ephemeral Studio view must fail closed when focus or geometry changes."""
import unittest
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "remote"))
from surface import Window, View, command, caption


class SurfaceTest(unittest.TestCase):
    def setUp(self):
        self.editor = Window(1, "studio", 15, 20, 750, 360)
        self.dialog = Window(2, "studio", 370, 30, 200, 150, 4)
        self.browser = Window(3, "browser", 20, 25, 830, 420)
        self.keys = Window(4, "keyboard", 20, 390, 830, 120)
        self.unknown = Window(5, "other", 400, 40, 100, 100)

    def test_allowed_frames_and_clip(self):
        view = View((self.editor, self.dialog, self.unknown), 2)
        self.assertEqual(view.area, (15, 20, 765, 380))
        self.assertEqual(view.panel, [355, 10, 200, 150])
        self.assertEqual(view.target(355, 10), (370, 30, 2))
        self.assertEqual(view.target(749, 359), (764, 379, 1))
        self.assertEqual(view.mask, 4)
        for xy in [(-1, 0), (0, -1), (750, 0), (0, 360), (385, 20), (484, 119)]:
            self.assertIsNone(view.target(*xy))
        self.assertEqual(View((self.dialog, self.dialog), 2).mask, 0)

    def test_hidden_windows_receive_no_clicks(self):
        windows = (self.editor, self.dialog, self.browser, self.keys, self.unknown)
        for front, trusted in [(3, False), (4, False), (5, True), (99, True)]:
            view = View(windows, front, trusted)
            self.assertIsNone(view.area)
            self.assertIsNone(view.panel)
            self.assertIsNone(view.target(40, 40))
            self.assertEqual(view.mask, 0)
        visible = View(windows, 4, True)
        self.assertEqual(visible.owners, {"browser", "keyboard"})
        self.assertEqual(visible.target(30, 375), (50, 400, 4))
        self.assertEqual(visible.keypad, [0, 365, 830, 120])
        self.assertEqual(visible.key_target(30, 375), (50, 400, 4))
        self.assertIsNone(visible.key_target(0, 0))
        self.assertIsNone(View(windows, 4, False).key_target(30, 375))
        self.assertIsNone(View((self.editor, self.dialog), 2).key_target(30, 30))
        self.assertEqual(visible.target(0, 0), (20, 25, 3))
        self.assertIsNone(visible.target(381, 16))
        self.assertEqual(visible.mask, 0)
        self.assertEqual(View(windows, 1, True).owners, {"studio"})

    def test_only_discrete_commands_for_current_frame(self):
        for action in ["view", "open", "focus", "browser", "keyboard"]:
            self.assertEqual(command(action, 0, 1), (action,))
        for text in ["@0 enter", "@80 tap 2 4", "@081 next", "@81 tap 2 4\n", "@81 tap -1 4",
                     "@81 tap 15000 0", "menu 1 4", "@81 description 3", "@81 name", "@81 name 0",
                     "@81 name 1\n", "@81 paste text", "@81 x " + "1" * 75, b"view", "@81 é"]:
            self.assertIsNone(command(text, 81, 2))
        self.assertIsNone(command("@0 enter", 0, 6))
        self.assertEqual(command("@81 tap 2 4", 81, 6), ("tap", 2, 4))
        self.assertEqual(command("@81 keytap 2 4", 81, 6), ("keytap", 2, 4))
        self.assertIsNone(command("@80 keytap 2 4", 81, 6))
        self.assertEqual(command("@81 name", 81, 1), ("name", 1))
        self.assertEqual(command("@81 description 6", 81, 6), ("description", 6))
        self.assertEqual(command("@81 back", 81, 6), ("back",))

    def test_single_manual_mask_caption(self):
        title="Rayro · Masque 1 / 1".encode()
        selected = Window(6, "studio", 200, 40, 100, 220, caption(title, 1))
        self.assertEqual(View((self.editor, selected), 1).mask, 1)
        self.assertEqual(View((self.editor, selected, self.browser), 3, True).mask, 0)
        self.assertEqual(caption(title, 2), 0)
        self.assertEqual(caption(title + b" ", 1), 0)

    def test_caption_never_transmits_window_names(self):
        for i in range(1, 7):
            label = f"Rayro · Masque {i} / 6".encode()
            self.assertEqual(caption(label, 6), i)
            self.assertEqual(caption(f"Rayro · Mask {i} / 6".encode(), 6), i)
            for wrong in [label.decode(), label + b"\n", b"prefix" + label, b"other"]:
                self.assertEqual(caption(wrong, 6), 0)
            for count in [0, 1, 5, 7]:
                self.assertEqual(caption(label, count), 0)


if __name__ == "__main__":
    unittest.main()
