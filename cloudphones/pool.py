"""The common list of proxies that phones take theirs from."""
import json
import os
import re
import secrets
import threading
import time
from contextlib import ExitStack
from pathlib import Path

import device
import meta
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


def endpoint(proxy):
    return proxy["type"], proxy["server"].lower(), proxy["server_port"]


def parse_address(line, kind):
    try:
        p = proxies.parse(line.strip(), kind)
    except ValueError:
        raise UserError("Проверьте формат адреса") from None
    labels = p["server"].split(".")
    if any(not s or len(s) > 63 or s.startswith("-") or s.endswith("-") for s in labels):
        raise UserError("Проверьте доменное имя")
    if all(s.isdigit() for s in labels) and (len(labels) != 4 or any(len(s) > 3 or int(s) > 255 for s in labels)):
        raise UserError("Проверьте IP-адрес")
    return p


def add(text, kind, preview=False):
    lines = [(n, x) for n, x in enumerate(str(text).splitlines(), 1) if x.strip()]
    if not 0 < len(lines) <= 500:
        raise UserError("Вставь от 1 до 500 строк, по одному прокси в строке")
    new = []
    for number, row in lines:
        try:
            new.append(parse_address(row, kind))
        except UserError as e:
            raise UserError(f"Строка {number}: {e}")
    with guard:
        items = load()
        known, added = {endpoint(x["proxy"]) for x in items}, 0
        for proxy in new:
            if endpoint(proxy) not in known:
                known.add(endpoint(proxy))
                items.append({"id": secrets.token_hex(4), "proxy": proxy, "seen": None})
                added += 1
        if added and not preview:
            store(items)
    return {"added": added, "repeated": len(new) - added}


def remove(key):
    get(key)
    with guard:
        store([x for x in load() if x["id"] != key])


def connections():
    used = {}
    for phone in device.phones():
        proxy = proxies.saved(phone["port"])
        if proxy:
            used.setdefault(endpoint(proxy), []).append((phone["name"], phone["port"], proxy))
    return used


def describe(p, seen):
    """Public fields for list, connection preview and current phone. No credentials."""
    return {"proxy": proxies.short(p), "country": proxies.country_of(p),
            "host": p["server"], "port": p["server_port"], "auth": bool(p.get("username")),
            "type": "http" if p["type"] == "http" else "socks5", "seen": seen}


def current(port):
    p = proxies.saved(port)
    if not p:
        return None
    # A phone may have its own credentials at a shared address.
    item = next((x for x in load() if same(p) == same(x["proxy"])), {})
    return describe(p, proxies.last_check(port)) | {
        "id": item.get("id"), "title": item.get("title"), "rotation": item.get("rotation"),
        "region": proxies.country_of(p) or item.get("region")}


def listing():
    used = connections()
    result = []
    for item in load():
        p = item["proxy"]
        linked = used.get(endpoint(p), [])
        result.append({**describe(p, item["seen"]), "id": item["id"],
                       "title": item.get("title", ""), "region": item.get("region", ""),
                       "rotation": item.get("rotation", False), "phones": [name for name, _, _ in linked]})
    return result


def save_profile(data, create_lock, available):
    key = data.get("id")
    title = meta.line(data.get("title", ""), 40, "Название")
    region = str(data.get("region", "")).upper()
    host = str(data["host"]).strip()
    port = str(data["port"])
    if region and not re.fullmatch("[A-Z]{2}", region):
        raise UserError("Страна должна быть указана двумя буквами")
    if not proxies.HOST.fullmatch(host) or not re.fullmatch("[0-9]{1,5}", port):
        raise UserError("Укажите IP или домен без протокола и порта")
    new = parse_address(f"{host}:{port}", data["type"])
    old = get(key)["proxy"] if key else None
    login, password = data.get("login", ""), data.get("password", "")
    if password and not login:
        raise UserError("Укажите логин для пароля")
    if login:
        if len(login) > 100 or len(password) > 200 or not (login + password).isprintable():
            raise UserError("Проверьте логин и пароль")
        new.update(username=login, password=password)
    elif old and old.get("username") and not data.get("clearAuth"):
        if endpoint(old) != endpoint(new):
            raise UserError("Для нового адреса введите логин и пароль заново или отключите авторизацию")
        new = dict(old)
    # Match the panel's device -> creation -> pool lock order. Never change
    # independent credentials that happen to use the same gateway.
    linked = connections().get(endpoint(old), []) if old and old != new else []
    with ExitStack() as locks:
        for name, _, _ in sorted(linked):
            locks.enter_context(device.lock(name))
            available(name)
        locks.enter_context(create_lock)
        locks.enter_context(guard)
        if old and (get(key)["proxy"] != old or
                    (old != new and connections().get(endpoint(old), []) != linked)):
            raise UserError("Назначения изменились. Обновите список")
        items = load()
        if any(x["id"] != key and endpoint(x["proxy"]) == endpoint(new) for x in items):
            raise UserError("Такой адрес с этим протоколом уже есть в списке")
        if key:
            item = next(x for x in items if x["id"] == key)
        else:
            item = {"id": secrets.token_hex(4)}
            items.append(item)
        if old != new:
            item["seen"] = None
        item.update(proxy=new, title=title, region=region, rotation=data.get("rotation") is True)
        changed = []
        try:
            for _, number, current in linked:
                if same(current) != same(old):
                    continue
                changed.append((number, current))
                country = proxies.country_of(current)
                replacement = proxies.with_country(new, country) if country and proxies.country_of(new) else new
                proxies.apply(number, replacement)
            store(items)
        except Exception:
            failed = False
            for number, current in reversed(changed):
                try:
                    proxies.apply(number, current)
                except Exception:
                    failed = True
            if failed:
                raise UserError("Не все подключения восстановлены. Проверьте телефоны") from None
            raise
    return {"id": item["id"], "updated": len(changed)}


def check(key):
    target = get(key)["proxy"]
    seen = proxies.check_direct(target)
    with guard:
        items = load()
        for x in items:
            if x["id"] == key and x["proxy"] == target:
                x["seen"] = seen or {"failed": True, "time": int(time.time())}
                break
        else:
            raise UserError("Адрес изменился во время проверки")
        store(items)
    if not seen:
        raise UserError("Прокси не отвечает")
    return seen


def require_free(proxy, phones):
    key = endpoint(proxy)
    for phone in phones:
        other = proxies.saved(phone["port"])
        if other and endpoint(other) == key:
            raise UserError("Выбранный прокси уже занят. Обновите список")
