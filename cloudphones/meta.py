"""Group, tags, note, language and time zone of a phone. Kept on the server, survives a reset."""
import json
import re
import threading
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import device
import proxies
from proxies import UserError

EMPTY = {"group": "", "tags": [], "note": "", "timezone": "", "locale": "", "idle": 0,
         "by_proxy": False, "geo": False, "wifi": False}
ZONE = re.compile(r"[A-Za-z_]+(/[A-Za-z0-9_+-]+){0,2}")
LOCALE = re.compile(r"[a-z]{2,3}-[A-Z]{2}")
group_lock = threading.Lock()


def groups():
    """Keep explicitly created groups even before their first phone is added."""
    try:
        return json.loads((device.STATE / "groups.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        return []


def save_group(value, remove=False):
    name = line(value, 40, "Группа") if isinstance(value, str) else ""
    if not name:
        raise UserError("Введите название группы")
    with group_lock:
        saved = groups()
        assigned = {read(p["name"])["group"] for p in device.phones()}
        if remove:
            if name not in saved or name in assigned:
                raise UserError("Удалить можно только пустую группу")
            saved.remove(name)
        else:
            if any(g.casefold() == name.casefold() for g in [*saved, *assigned]):
                raise UserError("Такая группа уже есть")
            saved.append(name)
        device.STATE.mkdir(parents=True, exist_ok=True, mode=0o700)
        path = device.STATE / "groups.json"
        temp = path.with_suffix(".tmp")
        temp.write_text(json.dumps(saved, ensure_ascii=False), encoding="utf-8")
        temp.replace(path)
    return name


def read(name):
    try:
        return EMPTY | json.loads((device.STATE / name / "meta.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return dict(EMPTY)


def line(value, limit, what):
    value = str(value).strip()
    if len(value) > limit or value and not value.isprintable():
        raise UserError(f"{what}: одна строка до {limit} символов")
    return value


def title(value):
    text = line(value, 24, "Название телефона") if isinstance(value, str) else ""
    if not text or re.search(r"[\\/<>]", text):
        raise UserError("Введите название до 24 символов без служебных знаков")
    return text


def validated(new):
    data = {}
    if "title" in new:
        data["title"] = title(new["title"])
    if "group" in new:
        data["group"] = line(new["group"], 40, "Группа")
    if "tags" in new:
        if not isinstance(new["tags"], list) or len(new["tags"]) > 10:
            raise UserError("Не больше 10 меток")
        data["tags"] = list(dict.fromkeys(t for t in (line(x, 30, "Метка") for x in new["tags"]) if t))
    if "note" in new:
        note = str(new["note"]).strip()
        if len(note) > 1000:
            raise UserError("Заметка: до 1000 символов")
        data["note"] = note
    for key, pattern, what in (("timezone", ZONE, "Часовой пояс, например Europe/Amsterdam"), ("locale", LOCALE, "Язык, например ru-RU")):
        if key in new:
            value = str(new[key]).strip()
            if value and not pattern.fullmatch(value):
                raise UserError("Неверное значение. " + what)
            if key == "timezone" and value:
                try:
                    ZoneInfo(value)
                except (ZoneInfoNotFoundError, ValueError):
                    raise UserError("Выберите часовой пояс из списка") from None
            data[key] = value
    if "idle" in new:
        if type(new["idle"]) is not int or not (new["idle"] == 0 or 5 <= new["idle"] <= 1440):
            raise UserError("Автовыключение: от 5 до 1440 минут или 0")
        data["idle"] = new["idle"]
    for key in ("by_proxy", "geo"):
        if key in new:
            if type(new[key]) is not bool:
                raise UserError("Неверное значение переключателя")
            data[key] = new[key]
    if "wifi" in new:
        if type(new["wifi"]) is not bool:
            raise UserError("Неверное значение переключателя Wi-Fi")
        data["wifi"] = new["wifi"]
    return data


def change(name, new):
    data = read(name) | validated(new)
    path = device.folder(name) / "meta.json"
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    temp.replace(path)


def prepare_once(name):
    """One-time setup after a phone first boots, apart from the user's own settings.
    Turns the sound on: redroid already has an audio output, we just raise each stream to its
    top so apps have working sound. A mark on the server keeps it to once per phone."""
    mark = device.folder(name) / "prepared"
    if mark.exists():
        return
    device.as_root(name, "for s in 1 2 3 4 5; do "
                   "max=$(cmd media_session volume --stream $s --get 2>&1 | grep -oE '[0-9]+]' | grep -oE '[0-9]+'); "
                   "[ -n \"$max\" ] && cmd media_session volume --stream $s --set $max >/dev/null 2>&1; done")
    mark.write_text("1")


def apply_settings(name, port=None):
    """Ordinary Android settings. Returns True when the phone has to restart for the new language."""
    data, mark = read(name), device.folder(name) / "settings"
    done = json.loads(mark.read_text()) if mark.exists() else {}
    # On a proxied redroid the default captive-portal probe may never succeed:
    # Android keeps the only network as CAPTIVE_PORTAL (not VALIDATED), and
    # GMS Auth then fails the authCode exchange with NETWORK_ERROR. These
    # phones are test devices with a controlled proxy, so disable portal
    # detection and let the network be validated after the restart.
    validation_fix = not done.get("captive_portal")
    if validation_fix:
        device.as_root(name, "settings put global captive_portal_mode 0")
        done["captive_portal"] = 1
    if data.get("by_proxy"):
        if port is None:
            want = None
        else:
            place = proxies.geo(port)
            want = ({"timezone": place["timezone"], "locale": place["locale"]}
                    if place else None)
    else:
        want = {k: data[k] for k in ("timezone", "locale")}
    if want is None:
        # Auto-region is on but the proxy location is not known yet. Do not erase
        # the working manual values; just retry after the geo negative-cache.
        if validation_fix:
            mark.write_text(json.dumps(done))
            return True
        return False
    settled = all(not v or done.get(k) == v for k, v in want.items())
    if settled and not validation_fix:
        return False
    if settled:
        mark.write_text(json.dumps(done))
        return True
    if want["timezone"] and done.get("timezone") != want["timezone"]:
        device.as_root(name, f"settings put global auto_time_zone 0 && cmd alarm set-timezone {want['timezone']}")
    language = want["locale"] and done.get("locale") != want["locale"]
    if language:
        device.as_root(name, f"setprop persist.sys.locale {want['locale']}")
    mark.write_text(json.dumps(done | want))
    return bool(language or validation_fix)
