"""Local panel identities and sessions. No implicit access from localhost."""

import argparse
import getpass
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import threading
import time
from contextlib import contextmanager
from http.cookies import CookieError, SimpleCookie
from pathlib import Path
from urllib.parse import urlsplit

from proxies import UserError

DIR = Path(__file__).resolve().parent / "accounts"
COOKIE_NAME = "cp_session"
INITIAL_PASSWORD = "INITIAL-ADMIN-PASSWORD.txt"
NAME = re.compile(r"[a-z0-9][a-z0-9_.-]{1,31}")
SESSION_IDLE = 12 * 3600
SESSION_MAX = 7 * 86400
FAIL_WINDOW = 300
MIN_PASSWORD = 15
PERMISSIONS = [
    ("view", "Просмотр телефонов, экранов и журнала"),
    ("control", "Управление телефоном, ввод и запись экрана"),
    ("create", "Создание телефонов"),
    ("delete", "Удаление и сброс телефонов"),
    ("proxy", "Управление прокси и странами"),
    ("apps", "Установка приложений и библиотека APK"),
    ("settings", "Настройки телефонов, шаблоны, условия и знания"),
    ("checks", "Проверки приложений"),
    ("files", "Обмен файлами с телефоном"),
    ("api_keys", "Выдача ключей с полным доступом к API /v1"),
    ("users", "Управление пользователями и ролями"),
    ("archive", "Архивация и восстановление телефонов"),
]
PERM_KEYS = [name for name, title in PERMISSIONS]
# Bound concurrent scrypt memory usage on a small VPS.
_HASH_SLOTS = threading.BoundedSemaphore(2)


@contextmanager
def _db(write=False):
    db = sqlite3.connect(DIR / "panel.sqlite3", timeout=10)
    db.row_factory = sqlite3.Row
    try:
        db.execute("PRAGMA foreign_keys=ON")
        with db:
            if write:
                db.execute("BEGIN IMMEDIATE")
            yield db
    finally:
        db.close()


def init():
    DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    DIR.chmod(0o700)
    with _db() as db:
        (DIR / "panel.sqlite3").chmod(0o600)
        db.executescript("""
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS roles(
                name TEXT PRIMARY KEY, title TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS permissions(
                name TEXT PRIMARY KEY, title TEXT NOT NULL, builtin INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS grants(
                role TEXT REFERENCES roles(name) ON DELETE CASCADE,
                perm TEXT REFERENCES permissions(name) ON DELETE CASCADE,
                PRIMARY KEY(role,perm));
            CREATE TABLE IF NOT EXISTS users(
                name TEXT PRIMARY KEY, display TEXT NOT NULL, role TEXT NOT NULL REFERENCES roles(name),
                salt BLOB NOT NULL, digest BLOB NOT NULL, must_change INTEGER NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 1, last_login INTEGER);
            CREATE TABLE IF NOT EXISTS sessions(
                id BLOB PRIMARY KEY, user TEXT REFERENCES users(name) ON DELETE CASCADE,
                born INTEGER NOT NULL, seen INTEGER NOT NULL);
            CREATE INDEX IF NOT EXISTS by_user ON sessions(user);
            CREATE TABLE IF NOT EXISTS attempts(
                key TEXT PRIMARY KEY, count INTEGER NOT NULL, since INTEGER NOT NULL);
        """)
        db.execute("BEGIN IMMEDIATE")
        # A custom permission may become a system operation in a later release.
        # Discard its old grants rather than silently elevating existing users.
        db.executemany("DELETE FROM permissions WHERE builtin=0 AND name=?", [(p,) for p in PERM_KEYS])
        db.executemany("INSERT INTO permissions VALUES(?,?,1) ON CONFLICT(name) DO UPDATE "
                       "SET title=excluded.title,builtin=1", PERMISSIONS)
        if db.execute("INSERT OR IGNORE INTO roles VALUES('admin','Администратор')").rowcount:
            db.executemany("INSERT INTO roles VALUES(?,?)",
                           [("operator", "Оператор"), ("viewer", "Наблюдатель")])
            db.executemany("INSERT INTO grants VALUES(?,?)",
                           [("operator", "view"), ("operator", "control"), ("viewer", "view")])
        _prune(db)


def _prune(db):
    now = int(time.time())
    db.execute("DELETE FROM sessions WHERE seen<=? OR born<=?", (now - SESSION_IDLE, now - SESSION_MAX))
    db.execute("DELETE FROM attempts WHERE since<=?", (now - FAIL_WINDOW,))


def _digest(password, salt):
    if not isinstance(password, str) or len(password) > 200 or not password.isprintable():
        raise UserError("Введите пароль длиной до 200 печатных знаков")
    if not _HASH_SLOTS.acquire(timeout=2):
        raise UserError("Сервер занят. Повторите попытку через минуту")
    try:
        return hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=3, dklen=32, maxmem=64*1024**2)
    finally:
        _HASH_SLOTS.release()


def _password(password):
    if not isinstance(password, str) or len(password.strip()) < MIN_PASSWORD:
        raise UserError(f"В пароле должно быть не меньше {MIN_PASSWORD} знаков без пробелов по краям")
    salt = secrets.token_bytes(16)
    return salt, _digest(password, salt)


def bootstrap(password=None, *, reset=False):
    """Create the first admin once. Recovery requires explicit local CLI access."""
    with _db(write=True) as db:
        if not reset and db.execute("SELECT 1 FROM users LIMIT 1").fetchone():
            return False
        temporary = password is None
        if temporary:
            password = secrets.token_urlsafe(21)
        salt, digest = _password(password)
        db.execute("""INSERT INTO users(name,display,role,salt,digest,must_change)
                      VALUES('admin','Администратор','admin',?,?,?)
                      ON CONFLICT(name) DO UPDATE SET role='admin',salt=excluded.salt,
                      digest=excluded.digest,must_change=excluded.must_change,enabled=1""",
                   (salt, digest, temporary))
        db.execute("DELETE FROM sessions WHERE user='admin'")
        db.execute("DELETE FROM attempts WHERE key='login:admin'")
        path = DIR / INITIAL_PASSWORD
        if temporary:
            with os.fdopen(os.open(path, os.O_CREAT | os.O_WRONLY | os.O_TRUNC | os.O_NOFOLLOW, 0o600), 'w') as f:
                os.fchmod(f.fileno(), 0o600)
                f.write(password + "\n")
        else:
            path.unlink(missing_ok=True)
    return True


def _identifier(name):
    if not isinstance(name, str) or not NAME.fullmatch(name.strip().lower()):
        raise UserError("Используйте 2–32 латинские буквы, цифры, точку, дефис или подчёркивание. "
                        "Первым символом должна быть буква или цифра")
    return name.strip().lower()


def _title(value):
    if not isinstance(value, str) or not (1 <= len(value.strip()) <= 80) or not value.isprintable():
        raise UserError("Введите от 1 до 80 печатных знаков")
    return value.strip()


def _verify(name, password, ip):
    # Reserve a slot before hashing to limit concurrent guessing, even across processes.
    key = "login:" + name
    with _db(write=True) as db:
        _prune(db)
        for k, limit in [(key, 8), ("ip:" + ip, 60)]:
            if not db.execute("""INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(key)
                                  DO UPDATE SET count=count+1 WHERE count<?""", (k, int(time.time()), limit)).rowcount:
                raise UserError("Слишком много попыток. Попробуйте через пять минут")
        user = db.execute("SELECT * FROM users WHERE name=? AND enabled=1", (name,)).fetchone()
    digest = _digest(password, user["salt"] if user else secrets.token_bytes(16))
    if not user or not hmac.compare_digest(digest, user["digest"]):
        raise UserError("Проверьте логин и пароль")
    with _db(write=True) as db:
        db.execute("DELETE FROM attempts WHERE key=?", (key,))
        db.execute("UPDATE attempts SET count=count-1 WHERE key=? AND count>0", ("ip:" + ip,))
    return user["digest"]


def _token_id(token):
    return hashlib.sha256(token.encode()).digest()


def _issue(db, name):
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    db.execute("INSERT INTO sessions VALUES(?,?,?,?)", (_token_id(token), name, now, now))
    return token


def sign_in(username, password, ip="local"):
    name = _identifier(username)
    digest = _verify(name, password, ip)
    with _db(write=True) as db:
        if not db.execute("UPDATE users SET last_login=? WHERE name=? AND digest=? AND enabled=1",
                          (int(time.time()), name, digest)).rowcount:
            raise UserError("Проверьте логин и пароль")
        return _issue(db, name)


def sign_out(token):
    with _db(write=True) as db:
        db.execute("DELETE FROM sessions WHERE id=?", (_token_id(token),))


def _grants(db, role):
    query = "SELECT name FROM permissions" if role == "admin" else "SELECT perm FROM grants WHERE role=?"
    return sorted(row[0] for row in db.execute(query, () if role == "admin" else (role,)))


def _identity(db, token):
    now = int(time.time())
    row = db.execute("""SELECT u.name,u.display,u.role,u.last_login,r.title AS role_title,u.must_change,s.seen
                        FROM sessions s JOIN users u ON u.name=s.user JOIN roles r ON r.name=u.role
                        WHERE s.id=? AND s.seen>? AND s.born>? AND u.enabled=1""",
                     (_token_id(token), now - SESSION_IDLE, now - SESSION_MAX)).fetchone()
    if not row:
        return None
    who = dict(row)
    if now - who.pop("seen") >= 60:
        db.execute("UPDATE sessions SET seen=? WHERE id=?", (now, _token_id(token)))
    who["perms"] = _grants(db, who["role"])
    who["must_change"] = bool(who["must_change"])
    return who


def whoami(token):
    if token and re.fullmatch(r"[a-zA-Z0-9_-]{43}", token):
        with _db() as db:
            return _identity(db, token)
    return None


def allowed(who, perm):
    return bool(who and not who.get("must_change") and perm in who["perms"])


def _change_password(token, name, body, ip):
    old = body.get("old")
    new = body.get("new")
    digest = _verify(name, old, ip)
    if old == new:
        raise UserError("Новый пароль должен отличаться от текущего")
    salt, changed = _password(new)
    with _db(write=True) as db:
        if not _identity(db, token) or not db.execute(
                "UPDATE users SET salt=?,digest=?,must_change=0 WHERE name=? AND digest=?",
                (salt, changed, name, digest)).rowcount:
            raise UserError("Войдите заново")
        db.execute("DELETE FROM sessions WHERE user=?", (name,))
        if name == "admin":
            (DIR / INITIAL_PASSWORD).unlink(missing_ok=True)
        return _issue(db, name)


class Forbidden(UserError):
    pass


def _require(test):
    if not test:
        raise Forbidden("Для этого действия недостаточно прав")


def _role(db, name):
    if not db.execute("SELECT 1 FROM roles WHERE name=?", (name,)).fetchone():
        raise UserError("Такой роли нет")


def _can_manage(db, me, name):
    # Delegates may only manage roles strictly within their authority.
    if me["role"] != "admin":
        _require(name != "admin" and name != me["role"] and
                 set(_grants(db, name)) <= set(me["perms"]) - {"users"})


def _save_user(db, me, name, body, credentials):
    if not name:
        name = _identifier(body["login"])
        role = _identifier(body["role"])
        _role(db, role)
        _can_manage(db, me, role)
        if not credentials:
            raise UserError("Введите временный пароль")
        if not db.execute("""INSERT OR IGNORE INTO users(name,display,role,salt,digest,must_change)
                             VALUES(?,?,?,?,?,1)""",
                          (name, _title(body.get("display", name)), role, *credentials)).rowcount:
            raise UserError("Этот логин занят")
        return "создал пользователя", name, role

    user = db.execute("SELECT * FROM users WHERE name=?", (name,)).fetchone()
    if not user:
        raise UserError("Такого пользователя нет")
    if name == me["name"]:
        raise UserError("Для изменений своей учётной записи откройте профиль")
    _can_manage(db, me, user["role"])
    if body.get("remove") is True:
        db.execute("DELETE FROM users WHERE name=?", (name,))
        action = "удалил пользователя"
    elif credentials:
        db.execute("UPDATE users SET salt=?, digest=?,must_change=1 WHERE name=?", (*credentials, name))
        db.execute("DELETE FROM sessions WHERE user=?", (name,))
        db.execute("DELETE FROM attempts WHERE key=?", ("login:" + name,))
        action = "сбросил пароль пользователя"
    else:
        role = _identifier(body.get("role", user["role"]))
        _role(db, role)
        _can_manage(db, me, role)
        enabled = body.get("enabled", bool(user["enabled"]))
        if type(enabled) is not bool:
            raise UserError("Некорректный статус")
        db.execute("UPDATE users SET display=?,role=?,enabled=? WHERE name=?",
                   (_title(body.get("display", user["display"])), role, enabled, name))
        if not enabled:
            db.execute("DELETE FROM sessions WHERE user=?", (name,))
        action = "изменил пользователя"
    if not db.execute("SELECT 1 FROM users WHERE enabled=1 AND role='admin'").fetchone():
        raise UserError("Оставьте хотя бы одного активного администратора")
    if name == "admin" and (credentials or body.get("remove") is True):
        (DIR / INITIAL_PASSWORD).unlink(missing_ok=True)
    return action, name, ""


def _save_role(db, me, name, body):
    new = not name
    name = name or _identifier(body["name"])
    if name == "admin":
        raise UserError("Роль администратора защищена")
    if new:
        if db.execute("SELECT 1 FROM roles WHERE name=?", (name,)).fetchone():
            raise UserError("Роль с таким кодом уже есть")
    else:
        _role(db, name)
        _can_manage(db, me, name)
        if body.get("remove") is True:
            if db.execute("SELECT 1 FROM users WHERE role=?", (name,)).fetchone():
                raise UserError("Сначала назначьте пользователям другую роль")
            db.execute("DELETE FROM roles WHERE name=?", (name,))
            return "удалил роль", name, ""
    perms = body["perms"]
    if not isinstance(perms, list) or not all(isinstance(p, str) for p in perms):
        raise UserError("Выберите права из списка")
    if set(perms) - set(_grants(db, "admin")):
        raise UserError("Неизвестное право")
    if me["role"] != "admin":
        _require(set(perms) <= set(me["perms"]) - {"users"})
    db.execute("INSERT INTO roles VALUES(?,?) ON CONFLICT(name) DO UPDATE SET title=excluded.title",
               (name, _title(body.get("title", name))))
    db.execute("DELETE FROM grants WHERE role=?", (name,))
    db.executemany("INSERT INTO grants VALUES(?,?)", [(name, p) for p in set(perms)])
    return "сохранил роль", name, ", ".join(sorted(set(perms)))


def _save_permission(db, me, name, body):
    _require(me["role"] == "admin")
    if name:
        if not db.execute("SELECT 1 FROM permissions WHERE name=? AND builtin=0", (name,)).fetchone():
            raise UserError("Системные права защищены")
        if body.get("remove") is True:
            db.execute("DELETE FROM permissions WHERE name=?", (name,))
            return "удалил право", name, ""
        db.execute("UPDATE permissions SET title=? WHERE name=?", (_title(body["title"]), name))
    else:
        name = _identifier(body["name"])
        if not db.execute("INSERT OR IGNORE INTO permissions VALUES(?,?,0)", (name, _title(body["title"]))).rowcount:
            raise UserError("Право с таким кодом уже есть")
    roles = body.get("roles")
    if roles is not None:
        if not isinstance(roles, list):
            raise UserError("Выберите роли из списка")
        db.execute("DELETE FROM grants WHERE perm=?", (name,))
        for role in roles:
            _role(db, role)
            if role != "admin":
                db.execute("INSERT OR IGNORE INTO grants VALUES(?,?)", (role, name))
    return "сохранил право", name, ""


def _list(db, collection):
    if collection == "users":
        rows = db.execute("SELECT name,display,role,must_change,enabled,last_login FROM users ORDER BY name")
        return [dict(row, enabled=bool(row["enabled"]), must_change=bool(row["must_change"])) for row in rows]
    if collection == "roles":
        return [dict(row, builtin=row["name"] == "admin", perms=_grants(db, row["name"]))
                for row in db.execute("SELECT * FROM roles ORDER BY name")]
    return [dict(row, builtin=bool(row["builtin"]))
            for row in db.execute("SELECT * FROM permissions ORDER BY builtin DESC, rowid")]


def _body(handler):
    size = int(handler.headers.get("Content-Length", "0"))
    if not 0 < size <= 64 * 1024:
        raise UserError("Неверный размер запроса")
    body = json.loads(handler.rfile.read(size))
    if not isinstance(body, dict):
        raise UserError("Ожидается объект JSON")
    return body


def _cookie(token):
    secure = "; Secure" if os.environ.get("CP_SECURE_COOKIES") == "1" else ""
    return f"{COOKIE_NAME}={token}; Max-Age={SESSION_MAX if token else 0}; Path=/api; HttpOnly; SameSite=Strict{secure}"


def _read_cookie(handler):
    try:
        cookie = SimpleCookie(handler.headers.get("Cookie", "")).get(COOKIE_NAME)
        return cookie.value if cookie and re.fullmatch(r"[a-zA-Z0-9_-]{43}", cookie.value) else ""
    except CookieError:
        return ""


def _record(handler, *event):
    if hasattr(handler, "record"):
        handler.record(*event)


def _route(handler):
    path = urlsplit(handler.path).path
    post = handler.command == "POST"
    token = _read_cookie(handler)
    ip = handler.client_address[0]
    me = handler.who = whoami(token)
    ok = {"ok": True}
    if post and path == "/api/login":
        body = _body(handler)
        fresh = sign_in(body.get("login"), body.get("password"), ip)
        handler.who = whoami(fresh)
        if token:
            sign_out(token)
        _record(handler, "вошёл в панель")
        handler.reply(200, handler.who, cookie=_cookie(fresh))
    elif post and path == "/api/logout":
        if me:
            sign_out(token)
            _record(handler, "вышел из панели")
        handler.reply(200, ok, cookie=_cookie(""))
    elif not post and path == "/api/me":
        handler.reply(200, me or {"authenticated": False})
    elif not me:
        handler.reply(401, {"error": "Войдите в панель"})
    elif post and path == "/api/account/password":
        fresh = _change_password(token, me["name"], _body(handler), ip)
        _record(handler, "сменил свой пароль")
        handler.reply(200, ok, cookie=_cookie(fresh))
    elif me["must_change"]:
        handler.reply(403, {"error": "Замените временный пароль"})
    elif not post and path == "/api/account/permissions":
        with _db() as db:
            rows = _list(db, "permissions")
        handler.reply(200, [row for row in rows if row["name"] in me["perms"]])
    elif post and path in ("/api/account/profile", "/api/account/revoke"):
        body = _body(handler)
        with _db(write=True) as db:
            _require(_identity(db, token))
            if path.endswith("/revoke"):
                db.execute("DELETE FROM sessions WHERE user=? AND id<>?", (me["name"], _token_id(token)))
                action = "завершил другие сеансы"
            else:
                db.execute("UPDATE users SET display=? WHERE name=?", (_title(body["display"]), me["name"]))
                action = "изменил профиль"
        _record(handler, action)
        handler.reply(200, ok)
    elif match := re.fullmatch(r"/api/(users|roles|permissions)(?:/([a-z0-9_.-]+))?", path):
        collection, name = match.groups()
        _require(allowed(me, "users"))
        if post:
            body = _body(handler)
            credentials = _password(body["password"]) if collection == "users" and "password" in body else None
            with _db(write=True) as db:
                me = _identity(db, token)
                _require(allowed(me, "users"))
                if collection == "users":
                    event = _save_user(db, me, name, body, credentials)
                elif collection == "roles":
                    event = _save_role(db, me, name, body)
                else:
                    event = _save_permission(db, me, name, body)
            _record(handler, *event)
            handler.reply(200, ok)
        elif name:
            handler.reply(404, {"error": "Не найдено"})
        else:
            with _db() as db:
                result = _list(db, collection)
            handler.reply(200, result)
    else:
        return False
    return True


def handle(handler):
    """Call after Host and X-Panel validation, before serving protected endpoints."""
    try:
        return _route(handler)
    except Forbidden as error:
        handler.reply(403, {"error": str(error)})
    except sqlite3.Error:
        handler.reply(503, {"error": "База пользователей недоступна"})
    return True


def main():
    parser = argparse.ArgumentParser(description="Первичная настройка администратора панели")
    parser.add_argument("action", choices=["bootstrap", "reset-admin"])
    parser.add_argument("--prompt", action="store_true", help="Задать постоянный пароль через терминал")
    args = parser.parse_args()
    init()
    password = None
    if args.prompt or args.action == "reset-admin":
        password = getpass.getpass("Новый пароль администратора: ")
        if password != getpass.getpass("Повторите пароль: "):
            raise UserError("Пароли не совпадают")
    if bootstrap(password, reset=args.action == "reset-admin"):
        print("Логин администратора — admin")
        if password is None:
            print("Временный пароль находится в", DIR / INITIAL_PASSWORD)


if __name__ == "__main__":
    try:
        main()
    except UserError as err:
        raise SystemExit(str(err))
