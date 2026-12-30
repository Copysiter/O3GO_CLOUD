"""The text input API accepts multiline text but rejects other control characters."""
import base64
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "cloudphones"))
import panel  # noqa: E402


class TextInputTests(unittest.TestCase):
    def test_single_line_ascii_uses_fast_adb_input(self):
        with patch.object(panel, "adb", return_value=b"") as adb:
            panel.type_text("one", "hello world")
        self.assertEqual(adb.call_args.args[-1], "hello%sworld")

    def test_multiline_uses_adb_keyboard_and_preserves_newlines(self):
        with patch.object(panel, "adb", return_value=b"") as adb, \
                patch.object(panel.traffic, "packages", return_value={panel.KEYBOARD}), \
                patch.object(panel.time, "sleep"):
            panel.type_text("one", "привет\r\nмир")
        broadcast = next(call for call in adb.call_args_list if "ADB_INPUT_B64" in call.args)
        self.assertEqual(base64.b64decode(broadcast.args[-1]).decode(), "привет\nмир")

    def test_other_control_characters_are_rejected(self):
        with self.assertRaises(panel.UserError):
            panel.type_text("one", "bad\x00text")


if __name__ == "__main__":
    unittest.main()
