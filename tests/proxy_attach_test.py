"""The proxy route waits for the TUN interface to be IFF_UP, not just to exist."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "cloudphones"))
import proxies  # noqa: E402


class AttachTest(unittest.TestCase):
    def test_waits_for_tun_up_before_route(self):
        flags = iter(["0x1002", "0x1091"])
        commands = []
        with patch.object(proxies.Path, "read_text", new=lambda self: next(flags)), \
                patch.object(proxies.time, "sleep"), \
                patch.object(proxies, "run", side_effect=lambda cmd, **kw: commands.append(cmd) or b""):
            proxies.attach(5609)
        self.assertEqual(commands[0][0:2], ["sysctl", "-qw"])
        self.assertEqual(commands[1], ["ip", "route", "replace", "default", "dev", "cpt5609", "table", "5609"])

    def test_reports_tun_that_never_comes_up(self):
        with patch.object(proxies.Path, "read_text", new=lambda self: "0x1002"), \
                patch.object(proxies.time, "sleep"), \
                patch.object(proxies, "run") as run:
            with self.assertRaises(proxies.UserError) as caught:
                proxies.attach(5609)
        self.assertIn("cpt5609", str(caught.exception))
        run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
