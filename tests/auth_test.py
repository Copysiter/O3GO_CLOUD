"""Run with python3 tests/auth_test.py. Does not listen on a network port."""
import io
import json
import secrets
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "cloudphones"))
import accounts
from proxies import UserError


class AuthTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        old_dir = accounts.DIR
        self.addCleanup(setattr, accounts, "DIR", old_dir)
        accounts.DIR = Path(temp.name) / "accounts"
        accounts.init()
        self.initial = accounts.DIR / accounts.INITIAL_PASSWORD
        self.password = secrets.token_urlsafe(21)
        self.cookie = ""
        self.audit = []
        self.client_address = ("127.0.0.1", 50000)

    def reply(self, code, body, cookie=None):
        self.result = code, body
        if cookie is not None:
            self.attrs = cookie
            self.cookie = cookie.split(";")[0]

    def record(self, *args):
        self.audit.append(args)

    def request(self, path, body=None, status=200):
        self.path = "/api/" + path
        self.command = "POST" if body is not None else "GET"
        data = json.dumps(body).encode()
        self.headers = {"Content-Length": str(len(data)), "Cookie": self.cookie}
        self.rfile = io.BytesIO(data)
        self.result = None
        try:
            if not accounts.handle(self):
                self.reply(204, self.who)
        except UserError as error:
            self.reply(400, str(error))
        code, result = self.result
        self.assertEqual(code, status, f"{path} returned {code} instead of {status}")
        return result

    def sign_in(self):
        accounts.bootstrap(self.password)
        self.request("login", {"login": "Admin", "password": self.password})
        return self.cookie

    def test_bootstrap(self):
        self.assertEqual(self.request("me"), {"authenticated": False})
        self.request("phones", status=401)
        self.request("register", {}, 401)
        self.request("users", {"login": "nobody"}, 401)
        self.assertTrue(accounts.bootstrap())
        self.assertFalse(accounts.bootstrap(self.password))
        self.assertEqual(self.initial.stat().st_mode & 0o777, 0o600)
        self.assertEqual(accounts.DIR.stat().st_mode & 0o777, 0o700)
        pwd = self.initial.read_text().strip()
        me = self.request("login", {"login": "admin", "password": pwd})
        self.assertTrue(me["must_change"])
        self.assertFalse(accounts.allowed(me, "users"))
        self.assertIn("HttpOnly; SameSite=Strict", self.attrs)
        self.assertIn("Path=/api", self.attrs)
        first = self.cookie
        self.request("phones", status=403)
        self.request("users", status=403)
        self.request("account/profile", {"display": "me"}, 403)
        self.request("account/password", {"old": pwd, "new": pwd}, 400)
        self.request("account/password", {"old": pwd, "new": self.password})
        self.assertNotEqual(first, self.cookie)
        self.assertFalse(self.initial.exists())
        self.assertIsNone(accounts.whoami(first.split("=")[1]))
        self.assertFalse(self.request("phones", status=204)["must_change"])
        self.assertNotIn(pwd, str(self.audit))
        self.assertNotIn(self.password, str(self.audit))
        with accounts._db() as db:
            self.assertNotIn(self.password, "\n".join(db.iterdump()))
            self.assertNotIn(self.cookie.split("=")[1], "\n".join(db.iterdump()))

    def test_admin_guard_and_custom_rights(self):
        self.sign_in()
        self.request("roles/admin", {"perms": []}, 400)
        self.request("users/admin", {"enabled": False}, 400)
        self.request("users/admin", {"remove": True}, 400)
        self.request("users/admin", {"role": "viewer"}, 400)
        self.request("permissions/view", {"remove": True}, 400)
        self.request("permissions", {"name": "reports.export", "title": "Экспорт", "roles": ["viewer"]})
        self.assertIn("reports.export", self.request("me")["perms"])
        self.assertIn("reports.export", next(r for r in self.request("roles") if r["name"] == "viewer")["perms"])
        self.request("permissions/reports.export", {"title": "Выгрузка", "roles": ["unknown"]}, 400)
        self.assertEqual(self.request("permissions")[-1]["title"], "Экспорт")
        self.request("permissions/reports.export", {"remove": True})
        self.assertNotIn("reports.export", self.request("me")["perms"])

    def test_sessions(self):
        admin = self.sign_in()
        self.request("account/profile", {"display": "Алексей"})
        accounts.init()
        self.assertEqual(self.request("me")["display"], "Алексей")
        second = accounts.sign_in("admin", self.password)
        self.request("account/revoke", {})
        self.assertIsNone(accounts.whoami(second))
        self.request("logout", {})
        self.assertIn("Max-Age=0", self.attrs)
        self.cookie = admin
        self.request("phones", status=401)
        for column, period in (("born", accounts.SESSION_MAX), ("seen", accounts.SESSION_IDLE)):
            token = accounts.sign_in("admin", self.password)
            with accounts._db(write=True) as db:
                db.execute(f"UPDATE sessions SET {column}={column}-?", (period,))
            self.assertIsNone(accounts.whoami(token))

    def test_users_and_roles(self):
        admin = self.sign_in()
        self.request("roles", {"name": "review", "title": "Проверка", "perms": ["view"]})
        self.request("roles", {"name": "review", "title": "Дубликат", "perms": []}, 400)
        self.request("roles/review", {"perms": ["unknown"]}, 400)
        body = {"login": "test.user", "role": "review", "password": secrets.token_urlsafe(24)}
        self.request("users", dict(body, password="short"), 400)
        self.request("users", body)
        self.request("roles/review", {"remove": True}, 400)
        users = self.request("users")
        for field in ("salt", "digest", "password"):
            self.assertNotIn(field, users[0])
        self.cookie = ""
        self.request("login", body)
        self.request("account/password", {"old": body["password"], "new": self.password})
        user = self.cookie
        self.request("roles", status=403)
        self.assertEqual(self.request("me")["perms"], ["view"])
        self.cookie = admin
        self.request("roles/review", {"title": "Проверка", "perms": ["view", "control"]})
        self.cookie = user
        self.assertEqual(self.request("me")["perms"], ["control", "view"])
        self.cookie = admin
        self.request("users/test.user", {"role": "viewer", "enabled": False})
        self.cookie = user
        self.request("phones", status=401)
        self.request("login", dict(body, password=self.password), 400)
        self.cookie = admin
        self.request("users/test.user", {"enabled": True})
        token = accounts.sign_in("test.user", self.password)
        self.request("users/test.user", {"password": body["password"]})
        self.assertIsNone(accounts.whoami(token))
        token = accounts.sign_in("test.user", body["password"])
        self.assertTrue(accounts.whoami(token)["must_change"])
        self.request("users/test.user", {"remove": True})
        self.assertIsNone(accounts.whoami(token))
        self.request("roles/review", {"remove": True})

    def test_delegation(self):
        self.sign_in()
        self.request("roles", {"name": "manager", "perms": ["view", "users"]})
        self.request("users", {"login": "mgr", "role": "manager", "password": self.password})
        self.cookie = ""
        self.request("login", {"login": "mgr", "password": self.password})
        self.request("account/password", {"old": self.password, "new": secrets.token_urlsafe(21)})
        self.request("roles/manager", {"perms": []}, 403)
        self.request("roles/viewer", {"perms": ["users"]}, 403)
        self.request("roles/operator", {"remove": True}, 403)
        self.request("roles", {"name": "hidden", "perms": ["api_keys"]}, 403)
        self.request("users/admin", {"password": self.password}, 403)
        self.request("users", {"login": "new", "role": "admin", "password": self.password}, 403)
        self.request("users", {"login": "new", "role": "viewer", "password": self.password})
        self.request("users/new", {"role": "operator"}, 403)
        self.request("permissions", {"name": "custom", "title": "Custom"}, 403)

    def test_throttle_and_recovery(self):
        admin = self.sign_in()
        with patch.object(accounts, "_digest", return_value=b"unmatched") as derive:
            for _ in range(9):
                self.request("login", {"login": "admin", "password": "no"}, 400)
            self.assertEqual(derive.call_count, 8)
        new = secrets.token_urlsafe(24)
        accounts.bootstrap(new, reset=True)
        self.assertIsNone(accounts.whoami(admin.split("=")[1]))
        self.assertTrue(accounts.sign_in("admin", new))


if __name__ == "__main__":
    unittest.main()
