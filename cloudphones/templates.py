"""Saved settings for new phones. Settings only: no data, accounts or proxies."""
import json
import os
import secrets
import threading
from pathlib import Path

import device
import home
import images
import library
import meta
from proxies import UserError

FILE = Path(__file__).resolve().parent / "templates.json"
guard = threading.RLock()
SYSTEM, LATER = ("android", "google", "root", "certs"), (
    "group", "tags", "timezone", "locale", "idle", "by_proxy", "geo")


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


def get(key):
    for item in load():
        if item["id"] == key:
            return item
    raise UserError("Такого шаблона нет")


def save(title, name, apps):
    title = meta.line(title, 40, "Название")
    if not title:
        raise UserError("Дай шаблону название")
    if not isinstance(apps, list) or len(apps) > 20:
        raise UserError("Не больше 20 приложений")
    for file in apps:
        library.find(str(file))
    phone, extra = device.find(name), meta.read(name)
    item = {"id": secrets.token_hex(4), "title": title, "apps": [str(x) for x in apps], "screen": phone["screen"]["id"],
            "background": home.color(name), **{k: phone[k] for k in SYSTEM}, **{k: extra[k] for k in LATER}}
    with guard:
        items = load()
        if any(x["title"] == title for x in items):
            raise UserError("Шаблон с таким названием уже есть")
        store(items + [item])
    return {"id": item["id"]}


def remove(key):
    get(key)
    with guard:
        store([x for x in load() if x["id"] != key])


def finish(name, template):
    """What can be set only after the phone exists. Apps wait until Android has started."""
    meta.change(name, {k: template[k] for k in LATER})
    queue_apps(name, template["apps"])


def queue_apps(name, apps):
    if apps:
        (device.folder(name) / "apps-to-install").write_text(json.dumps(apps), encoding="utf-8")


def install_waiting(name):
    path = device.folder(name) / "apps-to-install"
    if not path.exists():
        return
    waiting = json.loads(path.read_text(encoding="utf-8"))
    while waiting:
        library.install(name, waiting[0])
        waiting.pop(0)
        path.write_text(json.dumps(waiting), encoding="utf-8")   # a failure later must not repeat this one
    path.unlink()
