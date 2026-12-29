"""Control of the phones by other programs: keys, leases, actions, screen reading, journal.

Listens on its own port, so a program can be given the API without the panel. A program takes a
phone (a lease), works with it and gives it back. Only phones created for a lease are ever deleted.
"""
import base64
import hashlib
import json
import math
import os
import re
import secrets
import shlex
import sqlite3
import threading
import time
from http.server import BaseHTTPRequestHandler
from xml.etree import ElementTree

import conditions
import device
import home
import library
import load
import meta
import pool
import proxies
import screens
import traffic
from proxies import UserError

PORT = 8201
FILE = device.HERE / "api.db"
RIGHTS = {"view": "смотреть", "control": "управлять", "create": "управлять и создавать разовые телефоны"}
PER_MINUTE = 120
PHONE_MEMORY = 3 * 1024 ** 3     # what a phone with a heavy app takes, measured with Instagram
MAX_LEASE = 24 * 60              # minutes
JOURNAL = 20000
DUMP = "/data/local/tmp/panel-ui.xml"
PACKAGE = re.compile(r"[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+")
core = None                      # the panel, which starts and deletes phones

guard, taking = threading.RLock(), threading.Lock()
connection, minutes_used, busy = None, {}, {}


class ApiError(Exception):
    def __init__(self, status, code, message, **more):
        super().__init__(message)
        self.status, self.code, self.more = status, code, more


# --- storage

def sql(query, *values):
    global connection
    with guard:
        if connection is None:
            os.close(os.open(FILE, os.O_CREAT | os.O_RDWR, 0o600))
            connection = sqlite3.connect(FILE, check_same_thread=False, isolation_level=None)
            connection.row_factory = sqlite3.Row
            connection.executescript("""
                CREATE TABLE IF NOT EXISTS keys(id TEXT PRIMARY KEY, name TEXT, hash TEXT UNIQUE, rights TEXT,
                    grp TEXT, phones INTEGER, created INTEGER, used INTEGER, revoked INTEGER);
                CREATE TABLE IF NOT EXISTS leases(id TEXT PRIMARY KEY, key TEXT, phone TEXT, name TEXT,
                    temporary INTEGER, created INTEGER, until INTEGER, ended INTEGER);
                CREATE UNIQUE INDEX IF NOT EXISTS one_lease ON leases(name) WHERE ended IS NULL;
                CREATE TABLE IF NOT EXISTS journal(id INTEGER PRIMARY KEY, time INTEGER, key TEXT, phone TEXT,
                    action TEXT, detail TEXT, result TEXT);""")
        return [dict(row) for row in connection.execute(query, values)]


def note(key, phone, action, detail="", result="ok"):
    """Never pass typed text or whole links here: they may hold passwords."""
    sql("INSERT INTO journal(time, key, phone, action, detail, result) VALUES(?,?,?,?,?,?)",
        int(time.time()), key["name"], phone, action, detail, result)


# --- keys, managed in the panel

def add_key(name, rights, group, phones):
    name, group = meta.line(name, 40, "Название"), meta.line(group, 40, "Группа")
    if not name:
        raise UserError("Дай ключу название, например имя программы")
    if rights not in RIGHTS:
        raise UserError("Неизвестные права")
    if type(phones) is not int or not 1 <= phones <= 100:
        raise UserError("Телефонов одновременно: от 1 до 100")
    secret = "cp_" + secrets.token_urlsafe(32)
    sql("INSERT INTO keys VALUES(?,?,?,?,?,?,?,NULL,NULL)", "key_" + secrets.token_hex(4), name,
        hashlib.sha256(secret.encode()).hexdigest(), rights, group, phones, int(time.time()))
    return {"key": secret}


def revoke(key):
    if not sql("SELECT 1 FROM keys WHERE id=? AND revoked IS NULL", key):
        raise UserError("Такого ключа нет")
    with taking:   # a lease that is being taken right now must not slip through
        sql("UPDATE keys SET revoked=? WHERE id=?", int(time.time()), key)
        sql("UPDATE leases SET until=0 WHERE key=? AND ended IS NULL", key)
    for lease in sql("SELECT * FROM leases WHERE key=? AND ended IS NULL AND phone IS NOT NULL", key):
        finish(lease)


def release(lease):
    found = sql("SELECT * FROM leases WHERE id=? AND ended IS NULL", lease)
    if not found:
        raise UserError("Телефон уже вернули")
    if not found[0]["phone"]:
        raise UserError("Телефон ещё создаётся, попробуй через минуту")
    finish(found[0])


def overview():
    return {"endpoint": f"http://127.0.0.1:{PORT}/v1",
            "keys": sql("SELECT id, name, rights, grp, phones, created, used, "
                        "(SELECT count(*) FROM leases WHERE key=keys.id AND ended IS NULL) AS busy "
                        "FROM keys WHERE revoked IS NULL ORDER BY created"),
            "leases": sql("SELECT l.id, k.name AS key, l.name AS phone, l.temporary, l.until FROM leases l "
                          "JOIN keys k ON k.id=l.key WHERE l.ended IS NULL ORDER BY l.created"),
            "journal": sql("SELECT time, key, phone, action, detail, result FROM journal ORDER BY id DESC LIMIT 200")}


def holders():
    return {x["phone"]: {"key": x["key"], "until": x["until"], "temporary": bool(x["temporary"])} for x in sql(
        "SELECT l.name AS phone, k.name AS key, l.until, l.temporary FROM leases l "
        "JOIN keys k ON k.id=l.key WHERE l.ended IS NULL")}


def who(header):
    found = re.fullmatch(r"Bearer (cp_[A-Za-z0-9_-]{43})", header or "")
    rows = found and sql("SELECT * FROM keys WHERE hash=? AND revoked IS NULL", hashlib.sha256(found[1].encode()).hexdigest())
    if not rows:
        raise ApiError(401, "bad_key", "Нужен действующий ключ: Authorization: Bearer cp_…")
    key, minute = rows[0], int(time.time() // 60)
    with guard:
        last, count = minutes_used.get(key["id"], (minute, 0))
        count = count + 1 if last == minute else 1
        minutes_used[key["id"]] = (minute, count)
    if count > PER_MINUTE:
        raise ApiError(429, "too_many_requests", f"Не больше {PER_MINUTE} запросов в минуту")
    if time.time() - (key["used"] or 0) > 30:
        sql("UPDATE keys SET used=? WHERE id=?", int(time.time()), key["id"])
    return key


def need(key, right):
    order = list(RIGHTS)
    if order.index(key["rights"]) < order.index(right):
        raise ApiError(403, "no_rights", f"Этому ключу нельзя {RIGHTS[right]}")


# --- phones

def iso(t):
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))


def visible(key):
    found = [p | {"meta": meta.read(p["name"])} for p in device.phones() if not core.checks.owns(p["name"]) and not core.archives.busy(p["name"])]
    return [p for p in found if not key["grp"] or p["meta"]["group"] == key["grp"]]


def phone(key, number):
    for p in visible(key):
        if p["id"] == number:
            return p
    raise ApiError(404, "no_phone", "Такого телефона нет или он не в группе этого ключа")


def shape(p, taken, key):
    seen, lease = p["seen"] or {}, taken.get(p["name"])
    state = "ready" if p["ready"] else "off" if not p["wanted"] else "booting" if p["state"] == "running" else "queued"
    return {"id": p["id"], "name": p["name"], "state": state, "problem": core.notes.get(p["name"]),
            "android": p["android"], "google": p["google"], "root": p["root"], "screen": p["screen"], "group": p["meta"]["group"], "tags": p["meta"]["tags"],
            "proxy": bool(p["proxy"]), "ip": seen.get("ip") if p["proxy"] else None, "country": seen.get("country") if p["proxy"] else None,
            "lease": lease and {"mine": lease["key"] == key["id"], "until": iso(lease["until"])}}


def taken_now():
    return {x["name"]: x for x in sql("SELECT * FROM leases WHERE ended IS NULL")}


def shown(key, p):
    return shape(p, taken_now(), key)


def room(phones):
    total = load.server().get("memory")
    coming = len(sql("SELECT 1 FROM leases WHERE phone IS NULL AND ended IS NULL"))
    if total and (sum(p["wanted"] for p in phones) + coming + 1) * PHONE_MEMORY > total:
        raise ApiError(503, "server_full", "На сервере не хватит памяти ещё на один телефон")


# --- leases

def fields(body, allowed):
    if not isinstance(body, dict):
        raise ApiError(400, "bad_request", "Нужен объект JSON")
    extra = set(body) - set(allowed)
    if extra:
        raise ApiError(400, "bad_request", f"Неизвестное поле: {sorted(extra)[0]}. Можно: {', '.join(allowed)}")
    for name, value in body.items():
        kind = allowed[name]
        if type(value) is not kind and not (kind is float and type(value) is int):
            raise ApiError(400, "bad_request", f"Поле {name}: неверный тип")
    return body


def lasting(body):
    minutes = body.get("minutes", 30)
    if not 1 <= minutes <= MAX_LEASE:
        raise ApiError(400, "bad_request", f"minutes: от 1 до {MAX_LEASE}")
    return minutes


def choose_proxy(body):
    """Leaving through the server's own address has to be asked for: a forgotten field must not do it."""
    wanted, country = body.get("proxy"), body.get("country", "").upper()
    if wanted == "none":
        if country:
            raise ApiError(400, "bad_request", "Страна работает только с прокси")
        return None
    items = pool.listing()
    if wanted:
        chosen = pool.get(wanted)["proxy"]
    elif country:
        fit = [x for x in items if x["country"] or (x["seen"] or {}).get("country") == country]
        if not fit:
            raise ApiError(409, "no_proxy", f"В списке прокси нет подходящего для {country}")
        chosen = pool.get(min(fit, key=lambda x: len(x["phones"]))["id"])["proxy"]
    else:
        raise ApiError(400, "bad_request", 'Укажи country, proxy или "proxy": "none" для выхода с IP сервера')
    return proxies.with_country(chosen, country) if country and proxies.country_of(chosen) else dict(chosen)


def take(key, body):
    fields(body, {"minutes": int, "phone": str, "group": str, "country": str, "android": str,
                  "root": bool, "clean": bool, "proxy": str, "screen": str, "background": str,
                  "device_profile": str})
    need(key, "create" if body.get("clean") else "control")
    minutes, lease = lasting(body), "ls_" + secrets.token_hex(12)
    clean = body.get("clean", False)
    if clean and body.get("root"):
        raise ApiError(403, "no_rights", "Телефон с Root создаёт администратор панели")
    if clean and "phone" in body or not clean and ("proxy" in body or "screen" in body or "background" in body):
        raise ApiError(400, "bad_request", "phone - для готового телефона, proxy, screen и background - только вместе с clean")
    if body.get("background") != "auto":
        home.validate(body.get("background"))
    screens.get(body.get("screen", screens.BASIC))
    proxy = choose_proxy(body) if clean else None
    group = meta.line(body.get("group", ""), 40, "Группа")
    if key["grp"] and group not in ("", key["grp"]):
        raise ApiError(403, "no_rights", "Этот ключ работает только со своей группой")
    with taking:
        if not sql("SELECT 1 FROM keys WHERE id=? AND revoked IS NULL", key["id"]):
            raise ApiError(401, "bad_key", "Ключ отозван")
        mine = sql("SELECT count(*) AS n FROM leases WHERE key=? AND ended IS NULL", key["id"])[0]["n"]
        if mine >= key["phones"]:
            raise ApiError(429, "too_many_phones", f"Этот ключ может держать телефонов: {key['phones']}")
        now = int(time.time())
        if clean:
            room(device.phones())
            name = "api-" + secrets.token_hex(5)   # never repeats, so it is safe to delete by name later
            # Until the phone exists the lease has no number. An hour is enough to download Android.
            sql("INSERT INTO leases VALUES(?,?,NULL,?,1,?,?,NULL)", lease, key["id"], name, now, now + 3600)
        else:
            p = free(key, body, group)
            if not p["wanted"]:
                room(device.phones())
            name = p["name"]
            sql("INSERT INTO leases VALUES(?,?,?,?,0,?,?,NULL)", lease, key["id"], p["id"], name, now, now + minutes * 60)
    if clean:
        warning = build(lease, name, proxy, body, group or key["grp"], minutes)
    else:
        warning = None
        with device.lock(name):
            if not any(x["id"] == p["id"] for x in visible(key)):
                finish(sql("SELECT * FROM leases WHERE id=?", lease)[0])
                raise ApiError(409, "phone_changed", "Телефон изменился")
            if not device.wanted(name):
                core.turn_on(name)
    note(key, name, "take", "разовый" if clean else "")
    return lease_view(key, lease) | ({"warning": warning} if warning else {})


def free(key, body, group):
    taken = taken_now()
    if "phone" in body:
        p = phone(key, body["phone"])
        if p["name"] in taken:
            raise ApiError(409, "phone_taken", "Телефон занят другой программой" if taken[p["name"]]["key"] != key["id"] else "Этот телефон уже у тебя")
        return p
    country = body.get("country", "").upper()
    fit = [p for p in visible(key) if p["name"] not in taken and body.get("android") in (None, p["android"])
           and body.get("root") in (None, p["root"]) and (not group or p["meta"]["group"] == group)
           and (not country or p["proxy"] and (p["seen"] or {}).get("country") == country)]
    if not fit:
        raise ApiError(409, "no_free_phone", "Свободного телефона с такими условиями нет")
    return max(fit, key=lambda p: (p["ready"], p["wanted"]))


def build(lease, name, proxy, body, group, minutes):
    with device.lock(name):   # finish() waits for this, so a phone is never left without a lease
        try:
            port = core.create(name, proxy, body.get("android") or core.images.versions()[0], False,
                               body.get("root", False), False, body.get("screen", screens.BASIC),
                               background=body.get("background"), device_profile=body.get("device_profile"))
            sql("UPDATE leases SET phone=? WHERE id=?", device.identity(name), lease)
            if group:
                meta.change(name, {"group": group})
            # A key revoked meanwhile has set the end to 0, and it stays so.
            sql("UPDATE leases SET phone=?, until=CASE until WHEN 0 THEN 0 ELSE ? END WHERE id=?",
                device.identity(name), int(time.time()) + minutes * 60, lease)
        except BaseException:
            finish(sql("SELECT * FROM leases WHERE id=?", lease)[0])
            raise
    if not proxy:
        return None
    try:
        seen = proxies.check(port)
    except UserError as e:
        return str(e)
    if body.get("country") and seen.get("country") != body["country"].upper():
        return f"Прокси дал другую страну: {seen.get('country')}"


def finish(lease):
    with device.lock(lease["name"]):
        if not sql("SELECT 1 FROM leases WHERE id=? AND ended IS NULL", lease["id"]):
            return
        if lease["temporary"]:
            sql("UPDATE leases SET until=0 WHERE id=?", lease["id"])   # if deleting fails, sweep() tries again
            # A failed creation or an old lease must never delete a namesake.
            owned = sql("SELECT phone FROM leases WHERE id=?", lease["id"])[0]["phone"]
            if owned and any(p["name"] == lease["name"] and p["id"] == owned for p in device.phones()):
                core.delete(lease["name"])
        sql("UPDATE leases SET ended=? WHERE id=?", int(time.time()), lease["id"])
    if lease["temporary"]:
        busy.pop(lease["name"], None)
    device.touch(lease["name"])   # the time without use starts now
    key = sql("SELECT * FROM keys WHERE id=?", lease["key"])[0]
    note(key, lease["name"], "return", "разовый телефон удалён" if lease["temporary"] else "")


def recover():
    """The panel was restarted while creating these phones, nobody will finish them."""
    sql("UPDATE leases SET until=0 WHERE phone IS NULL AND ended IS NULL")


def sweep():
    leases = sql("SELECT * FROM leases WHERE ended IS NULL")   # before the phones: new ones must not look lost
    exist = {p["id"] for p in device.phones()} if leases else set()
    for lease in leases:
        if lease["until"] <= time.time() or lease["phone"] and lease["phone"] not in exist:
            try:
                finish(lease)
            except (UserError, OSError) as e:
                print(f"lease of {lease['name']}: {e!r}", flush=True)
    sql("DELETE FROM journal WHERE id <= (SELECT max(id) FROM journal) - ?", JOURNAL)


def own_lease(key, lease):
    found = sql("SELECT * FROM leases WHERE id=? AND key=? AND ended IS NULL", lease, key["id"])
    if not found:
        raise ApiError(404, "no_lease", "Такой брони нет или она закончилась")
    return found[0]


def lease_view(key, lease):
    x = own_lease(key, lease)
    p = next((p for p in device.phones() if p["id"] == x["phone"]), None)
    return {"lease": x["id"], "until": iso(x["until"]), "temporary": bool(x["temporary"]),
            "phone": p and shown(key, p | {"meta": meta.read(p["name"])})}


def held(key, p):
    if not sql("SELECT 1 FROM leases WHERE key=? AND phone=? AND ended IS NULL AND until>?", key["id"], p["id"], time.time()):
        raise ApiError(409, "not_yours", "Сначала возьми этот телефон: POST /v1/leases")


def working(p):
    if not p["ready"]:
        raise ApiError(409, "not_ready", "Телефон ещё не загрузился или выключен")


# --- the screen as text

def read_ui(name):
    for _ in range(2):
        out = device.quick(name, "exec-out", f"rm -f {DUMP}; uiautomator dump {DUMP} >/dev/null 2>&1; head -c 4000001 {DUMP} 2>/dev/null; rm -f {DUMP}")
        if out.strip():
            return elements(out)
    raise ApiError(409, "screen_unreadable", "Экран не читается: на нём всё время что-то движется или приложение не отдаёт текст")


def elements(xml):
    # The file comes from the phone, where an app may have replaced it.
    if len(xml) > 4000000 or b"<!DOCTYPE" in xml or b"<!ENTITY" in xml:
        raise ApiError(409, "screen_unreadable", "Телефон прислал неверное описание экрана")
    try:
        tree = ElementTree.fromstring(xml)
    except ElementTree.ParseError:
        raise ApiError(409, "screen_unreadable", "Телефон прислал неверное описание экрана")
    result = []
    for node in tree.iter("node"):
        box = re.fullmatch(r"\[(-?\d{1,5}),(-?\d{1,5})\]\[(-?\d{1,5}),(-?\d{1,5})\]", node.get("bounds", ""))
        if not box:
            continue
        x1, y1, x2, y2 = map(int, box.groups())
        item = {"text": node.get("text", ""), "description": node.get("content-desc", ""), "id": node.get("resource-id", ""),
                "kind": node.get("class", "").split(".")[-1], "box": [x1, y1, x2, y2], "x": (x1 + x2) // 2, "y": (y1 + y2) // 2,
                **{k: node.get(k) == "true" for k in ("clickable", "enabled", "checked", "scrollable", "password")}}
        if x2 > x1 and y2 > y1 and (item["text"] or item["description"] or item["id"] or item["clickable"]):
            result.append(item)
    return result


def matching(items, text):
    """Elements with this text. A button and the label inside it count as one."""
    plain = lambda s: " ".join(s.split()).casefold()
    want = plain(text)
    fit = [x for x in items if want in (plain(x["text"]), plain(x["description"]))] or \
          [x for x in items if want in plain(x["text"]) or want in plain(x["description"])]
    inside = lambda a, b: a[0] >= b[0] and a[1] >= b[1] and a[2] <= b[2] and a[3] <= b[3]
    result = []
    for x in fit:
        same = next((i for i, y in enumerate(result) if inside(x["box"], y["box"]) or inside(y["box"], x["box"])), None)
        if same is None:
            result.append(x)
        elif inside(x["box"], result[same]["box"]):
            result[same] = x
    return result


def wait_for(name, text, seconds, still_mine):
    end = time.time() + seconds
    while True:
        try:
            found = matching(read_ui(name), text)
        except ApiError:   # the page is moving
            found = []
        if found or time.time() >= end:
            break
        still_mine()
        time.sleep(0.5)
    if not found:
        raise ApiError(409, "text_not_found", "Такого текста на экране нет")
    return found


# --- actions

STEPS = {   # name: (required fields, other fields)
    "tap": ({"x": int, "y": int}, {}), "tap_text": ({"text": str}, {"seconds": float, "index": int}),
    "swipe": ({"x1": int, "y1": int, "x2": int, "y2": int}, {"ms": int}), "key": ({"key": str}, {}),
    "type": ({"text": str}, {}), "open_url": ({"url": str}, {}), "open_app": ({"package": str}, {}),
    "close_app": ({"package": str}, {}), "install": ({"file": str}, {}), "wait": ({"seconds": float}, {}),
    "wait_text": ({"text": str}, {"seconds": float}), "screenshot": ({}, {})}


def checked(step):
    """Everything is checked before the first step runs."""
    if not isinstance(step, dict) or not isinstance(step.get("do"), str) or step["do"] not in STEPS:
        raise ApiError(400, "bad_request", "do: одно из " + ", ".join(STEPS))
    must, may = STEPS[step["do"]]
    fields(step, {"do": str} | must | may)
    for name in must:
        if name not in step:
            raise ApiError(400, "bad_request", f"{step['do']}: нет поля {name}")
    if not all(math.isfinite(step[k]) and 0 <= step[k] <= top for k, top in
               (("x", 9999), ("y", 9999), ("x1", 9999), ("y1", 9999), ("x2", 9999), ("y2", 9999), ("ms", 10000), ("seconds", 60), ("index", 999)) if k in step):
        raise ApiError(400, "bad_request", f"{step['do']}: число вне допустимых границ")
    if step["do"] == "key" and step["key"] not in core.KEYS:
        raise ApiError(400, "bad_request", "key: одно из " + ", ".join(core.KEYS))
    if step["do"] in ("tap_text", "wait_text") and not step["text"].strip():
        raise ApiError(400, "bad_request", "text: пустая строка")
    if "package" in step and not PACKAGE.fullmatch(step["package"]):
        raise ApiError(400, "bad_request", "package: например com.android.chrome")
    if "file" in step:
        library.find(step["file"])
    return step


def do(name, s, still_mine):
    kind = s["do"]
    if kind == "tap":
        core.act(name, {"action": "tap", "x": s["x"], "y": s["y"]})
    elif kind == "tap_text":
        found, index = wait_for(name, s["text"], s.get("seconds", 10), still_mine), s.get("index")
        if index is None and len(found) > 1:
            raise ApiError(409, "several_found", f"Таких мест на экране {len(found)}, добавь index от 0", places=[[x["x"], x["y"]] for x in found[:20]])
        if (index or 0) >= len(found):
            raise ApiError(409, "text_not_found", f"Таких мест на экране только {len(found)}")
        target = found[index or 0]
        still_mine()
        core.act(name, {"action": "tap", "x": target["x"], "y": target["y"]})
        return {"x": target["x"], "y": target["y"]}
    elif kind == "swipe":
        core.act(name, {"action": "swipe", "ms": 300} | {k: s[k] for k in ("x1", "y1", "x2", "y2", "ms") if k in s})
    elif kind == "key":
        core.act(name, {"action": "key", "key": s["key"]})
    elif kind == "type":
        core.type_text(name, s["text"])
    elif kind == "open_url":
        core.act(name, {"action": "url", "url": s["url"]})
    elif kind == "open_app":
        open_app(name, s["package"])
    elif kind == "close_app":
        device.adb(name, "shell", "am", "force-stop", s["package"])
    elif kind == "install":
        library.install(name, s["file"])
    elif kind == "wait":
        time.sleep(s["seconds"])
    elif kind == "wait_text":
        x = wait_for(name, s["text"], s.get("seconds", 20), still_mine)[0]
        return {"x": x["x"], "y": x["y"]}
    elif kind == "screenshot":
        return {"png": base64.b64encode(picture(name)).decode()}
    return {}


def open_app(name, package):
    main = "-a android.intent.action.MAIN -c android.intent.category.LAUNCHER"
    out = device.adb(name, "shell", f"cmd package resolve-activity --brief {main} {package}").decode("utf-8", "replace").split()
    if not out or not re.fullmatch(re.escape(package) + r"/[A-Za-z0-9_.$]+", out[-1]):
        raise ApiError(409, "no_app", "Такого приложения на телефоне нет")
    said = device.adb(name, "shell", f"am start -W {main} -n {shlex.quote(out[-1])} 2>&1")
    # "timeout" is a slow start: the app is opening, Android only stopped waiting for its first picture.
    if b"Status: ok" not in said and b"Status: timeout" not in said:
        raise ApiError(409, "not_opened", "Приложение не открылось")


def picture(name):
    return device.adb(name, "exec-out", "screencap", "-p", timeout=20)


def detail(step):
    if step["do"] == "open_url":
        host = re.match(r"https?://(?:[^/?#@]*@)?([^/?#:@]+)", step["url"])
        return host[1][:100] if host else ""
    return step.get("package") or step.get("file") or step.get("key") or ""


def actions(key, p, body):
    need(key, "control")
    if isinstance(body, dict) and "steps" in body:
        steps = fields(body, {"steps": list})["steps"]
        if not 1 <= len(steps) <= 50:
            raise ApiError(400, "bad_request", "steps: от 1 до 50 действий")
    else:
        steps = [body]
    steps = [checked(s) for s in steps]
    if sum(s.get("seconds", 0) for s in steps) > 300 or sum(s["do"] == "screenshot" for s in steps) > 5:
        raise ApiError(400, "bad_request", "В одном запросе: ожидание до 300 секунд и до 5 снимков")
    still_mine, results = lambda: held(key, p), []
    still_mine()
    device.touch(p["name"])
    with one_at_a_time(p["name"]):
        for i, step in enumerate(steps):
            try:
                still_mine()   # the lease may have ended, or the owner took the phone back
                working(p if i == 0 else phone(key, p["id"]))
                results.append({"do": step["do"]} | do(p["name"], step, still_mine))
            except (ApiError, UserError) as e:
                code = e.code if isinstance(e, ApiError) else "failed"
                note(key, p["name"], step["do"], detail(step), code)
                raise ApiError(409, code, str(e), step=i, results=results, **(e.more if isinstance(e, ApiError) else {}))
            note(key, p["name"], step["do"], detail(step))
    return {"results": results}


def one_at_a_time(name):
    with guard:
        return busy.setdefault(name, threading.Lock())


def power(key, p, body):
    need(key, "control")
    held(key, p)
    state = fields(body, {"state": str}).get("state")
    if state not in ("on", "off", "restart"):
        raise ApiError(400, "bad_request", "state: on, off или restart")
    if state == "on" and not p["wanted"]:
        room(device.phones())
    with device.lock(p["name"]):
        held(key, p)
        {"on": core.turn_on, "off": core.turn_off, "restart": core.restart}[state](p["name"])
    note(key, p["name"], "power", state)
    return shown(key, phone(key, p["id"]))


def conditions_for(key, p, body):
    need(key, "control")
    held(key, p)
    if not isinstance(body, dict):
        raise ApiError(400, "bad_request", "Нужен объект с условиями")
    with device.lock(p["name"]):
        held(key, p)
        try:
            conditions.change(p["name"], body)
        except UserError as e:
            raise ApiError(400, "bad_request", str(e))
        if p["ready"]:
            conditions.keep(p["name"])
    note(key, p["name"], "conditions", ", ".join(body) or "reset")
    return conditions.read(p["name"])


# --- requests

def answer(key, method, path, body):
    """Returns something to send as JSON, or bytes of a picture."""
    if (method, path) == ("GET", "/v1/me"):
        return {"name": key["name"], "rights": key["rights"], "group": key["grp"], "phones": key["phones"], "per_minute": PER_MINUTE}
    if (method, path) == ("GET", "/v1/phones"):
        taken = taken_now()
        return [shape(p, taken, key) for p in visible(key)]
    if (method, path) == ("GET", "/v1/conditions"):
        return {"choices": conditions.choices(), "events": conditions.EVENTS}
    if (method, path) == ("GET", "/v1/screens"):
        return screens.listing()
    if (method, path) == ("GET", "/v1/apps"):
        return [{"file": x["file"], "size": x["size"]} for x in library.listing()]
    if (method, path) == ("GET", "/v1/proxies"):
        need(key, "create")
        return [{"id": x["id"], "country": (x["seen"] or {}).get("country") or x["country"], "any_country": bool(x["country"]), "phones": len(x["phones"])} for x in pool.listing()]
    if path == "/v1/leases":
        if method == "GET":
            return [lease_view(key, x["id"]) for x in sql("SELECT id FROM leases WHERE key=? AND ended IS NULL", key["id"])]
        if method == "POST":
            return take(key, body)
    m = re.fullmatch(r"/v1/leases/(ls_[0-9a-f]{24})(/extend)?", path)
    if m:
        lease = own_lease(key, m[1])
        if method == "GET" and not m[2]:
            return lease_view(key, m[1])
        if method == "DELETE" and not m[2]:
            release(m[1])
            return {}
        if method == "POST" and m[2]:
            minutes = lasting(fields(body, {"minutes": int}))
            if not sql("UPDATE leases SET until=? WHERE id=? AND ended IS NULL AND phone IS NOT NULL AND until>? RETURNING id",
                       int(time.time()) + minutes * 60, m[1], time.time()):
                raise ApiError(409, "no_lease", "Бронь уже закончилась или телефон ещё создаётся")
            note(key, lease["name"], "extend", f"{minutes} мин")
            return lease_view(key, m[1])
    m = re.fullmatch(r"/v1/phones/(ph_[0-9a-f]{16})(?:/(ui|screenshot|log|actions|power|conditions|event|failures))?", path)
    if m:
        p, what = phone(key, m[1]), m[2]
        if method == "GET" and not what:
            return shown(key, p)
        if method == "GET" and what == "log":
            with device.lock(p["name"]):
                return traffic.view(p["name"])
        if method == "GET" and what in ("ui", "screenshot"):
            working(p)
            with one_at_a_time(p["name"]):
                result = {"elements": read_ui(p["name"])} if what == "ui" else picture(p["name"])
            note(key, p["name"], what)
            return result
        if method == "POST" and what == "actions":
            return actions(key, p, body)
        if method == "GET" and what == "conditions":
            return conditions.read(p["name"])
        if method == "GET" and what == "failures":
            working(p)
            return conditions.failures(p["name"])
        if method == "POST" and what == "conditions":
            return conditions_for(key, p, body)
        if method == "POST" and what == "event":
            need(key, "control")
            held(key, p)
            working(p)
            kind = fields(body, {"event": str}).get("event")
            device.touch(p["name"])
            with one_at_a_time(p["name"]):
                app = conditions.event(p["name"], kind, open_app)
            note(key, p["name"], "event", kind)
            return {"app": app}
        if method == "POST" and what == "power":
            return power(key, p, body)
    raise ApiError(404, "not_found", "Такого запроса нет")


class Handler(BaseHTTPRequestHandler):
    disable_nagle_algorithm = True
    timeout = 60   # a silent client must not hold a thread

    def reply(self, code, body):
        picture = isinstance(body, bytes)
        data = body if picture else json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "image/png" if picture else "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def error(self, status, code, message, **more):
        self.reply(status, {"error": {"code": code, "message": message}, **more})

    def serve(self):
        try:
            size = self.headers.get("Content-Length") or "0"
            if not re.fullmatch(r"\d{1,6}", size) or int(size) > 262144:
                return self.error(413, "too_big", "Запрос больше 256 КБ")
            raw = self.rfile.read(int(size))
            key = who(self.headers.get("Authorization"))
            try:
                body = json.loads(raw) if raw else {}
            except (ValueError, RecursionError):
                raise ApiError(400, "bad_request", "Тело запроса - не JSON")
            self.reply(200, answer(key, self.command, self.path.split("?")[0], body))
        except ApiError as e:
            self.error(e.status, e.code, str(e), **e.more)
        except UserError as e:
            self.error(400, "failed", str(e))
        except (ConnectionError, TimeoutError):
            pass   # the program has gone
        except Exception as e:
            print(f"api {self.command} {self.path.split('?')[0]}: {e!r}", flush=True)
            self.error(500, "server_error", "Ошибка на сервере, подробности в журнале службы cloudphones")

    do_GET = do_POST = do_DELETE = serve

    def log_message(self, *args):
        pass
