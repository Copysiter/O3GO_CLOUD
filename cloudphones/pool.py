"""The common list of proxies that phones take theirs from."""
import json
import os
import secrets
import threading
import time
from pathlib import Path

import device
import proxies
from proxies import UserError

FILE = Path(__file__).resolve().parent / "pool.json"
guard = threading.RLock()


def load():
    try:
        with guard:
            return json.loads(FILE.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return []


def store(items):
    temp = FILE.with_suffix(".tmp")
    with os.fdopen(os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False)
    os.replace(temp, FILE)


def same(proxy):
    # One proxy with another country is still the same proxy.
    return (proxy["type"], proxy["server"], proxy["server_port"],
            proxies.COUNTRY.sub("", proxy.get("username", "")), proxy.get("password", ""))


def get(key):
    for item in load():
        if item["id"] == key:
            return item
    raise UserError("Такого прокси в списке нет")


def add(text, kind):
    lines = [x.strip() for x in str(text).splitlines() if x.strip()]
    if not 0 < len(lines) <= 500:
        raise UserError("Вставь от 1 до 500 строк, по одному прокси в строке")
    new = []
    for number, row in enumerate(lines, 1):
        try:
            new.append(proxies.parse(row, kind))
        except UserError as e:
            raise UserError(f"Строка {number}: {e}")
    with guard:
        items = load()
        known, added = {same(x["proxy"]) for x in items}, 0
        for proxy in new:
            if same(proxy) not in known:
                known.add(same(proxy))
                items.append({"id": secrets.token_hex(4), "proxy": proxy, "seen": None})
                added += 1
        store(items)
    return {"added": added, "repeated": len(new) - added}


def remove(key):
    get(key)
    with guard:
        store([x for x in load() if x["id"] != key])


def listing():
    used = {}
    for phone in device.phones():
        proxy = proxies.saved(phone["port"])
        if proxy:
            used.setdefault(same(proxy), []).append(phone["name"])
    return [{"id": x["id"], "proxy": proxies.short(x["proxy"]), "country": proxies.country_of(x["proxy"]),
             "seen": x["seen"], "phones": used.get(same(x["proxy"]), [])} for x in load()]


def check(key):
    seen = proxies.check_direct(get(key)["proxy"])
    with guard:
        items = load()
        for x in items:
            if x["id"] == key:
                x["seen"] = seen or {"failed": True, "time": int(time.time())}
        store(items)
    if not seen:
        raise UserError("Прокси не отвечает")
    return seen


def require_free(proxy, phones):
    key = same(proxy)
    for phone in phones:
        other = proxies.saved(phone["port"])
        if other and same(other) == key:
            raise UserError("Выбранный прокси уже занят. Обновите список")
