"""One build of one's own app on several temporary phones at once, with a common report."""
import base64
import html
import json
import re
import secrets
import shutil
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import api
import crawler
import device
import library
import load
import meta
import pool
import traffic
from proxies import UserError

DIR = Path(__file__).resolve().parent / "reports"
KEPT, ID = 20, re.compile(r"[0-9a-f]{8}")
VARIANTS = {   # id: (title, screen, conditions, language)
    "usual": ("Обычный телефон", "basic", {}, None),
    "pixel": ("Pixel 7, жесты, вырез под камеру", "pixel-7", {"navigation": "gestures", "cutout": "hole"}, None),
    "large": ("Galaxy S24, очень крупный текст, тёмная тема", "galaxy-s24", {"font": "1.3", "theme": "dark"}, None),
    "weak": ("Слабый телефон и 3G", "basic", {"power": "1", "network": "3g"}, None),
    "breaks": ("Интернет с обрывами", "basic", {"network": "flaky"}, None),
    "side": ("Экран на боку", "basic", {"rotation": "1"}, None),
    "german": ("Немецкий язык, длинные слова", "basic", {}, "de-DE"),
    "arabic": ("Арабский язык, справа налево", "basic", {}, "ar-EG")}
ISSUES = {"small": "Мелкая кнопка", "unnamed": "Кнопка без подписи", "empty": "Пустой экран"}
core = None
guard, stop = threading.RLock(), threading.Event()
now = {}   # the check that is going on


def folder(key):
    if not ID.fullmatch(key) or not (DIR / key / "report.json").is_file():
        raise UserError("Такого отчёта нет")
    return DIR / key


def read(key):
    with guard:
        return json.loads((folder(key) / "report.json").read_text(encoding="utf-8"))


def write(report):
    path = DIR / report["id"] / "report.json"
    with guard:
        temp = path.with_suffix(".tmp")
        temp.write_text(json.dumps(report, ensure_ascii=False), encoding="utf-8")
        temp.replace(path)


def everything():
    found = []
    for path in DIR.glob("*/report.json") if DIR.exists() else ():
        if not ID.fullmatch(path.parent.name) or path.parent.is_symlink():
            continue
        try:
            with guard:
                report = json.loads(path.read_text(encoding="utf-8"))
                if isinstance(report, dict) and report.get("id") == path.parent.name:
                    found.append(report)
        except (OSError, ValueError):
            pass
    return sorted(found, key=lambda r: r["time"], reverse=True)


def overview():
    short = lambda r: {k: r[k] for k in ("id", "file", "time", "state", "minutes")} | {
        "phones": [{k: p[k] for k in ("title", "state", "error")} | {"crashes": len(p["result"]["crashes"]) if p["result"] else 0,
                   "screens": len(p["result"]["screens"]) if p["result"] else 0, "issues": len(p["result"]["issues"]) if p["result"] else 0} for p in r["phones"]]}
    return {"variants": [{"id": k, "title": v[0]} for k, v in VARIANTS.items()], "reports": [short(r) for r in everything()]}


def owns(name):
    return any(p["name"] == name for p in now.get("phones", ()))


def request_stop(key):
    with guard:
        if not now or key is not None and key != now["id"]:
            raise UserError("Эта проверка уже завершена. Обновите список")
        stop.set()


def start(file, variants, minutes, locale, proxied):
    library.find(file)
    if (not isinstance(variants, list) or not 1 <= len(variants) <= 5
            or any(not isinstance(v, str) or v not in VARIANTS for v in variants)
            or len(set(variants)) != len(variants)):
        raise UserError("Выберите от одного до пяти разных сценариев")
    if type(minutes) is not int or not 1 <= minutes <= 15:
        raise UserError("Обход: от 1 до 15 минут")
    if locale and not meta.LOCALE.fullmatch(locale):
        raise UserError("Неверный язык")
    with guard:
        if now:
            raise UserError("Одна проверка уже идёт. Дождись её или останови")
        phones = device.phones()
        if len(phones) + len(variants) > len(core.ADB_PORTS):
            raise UserError("Не хватает свободных портов для временных телефонов")
        server, busy = load.server(), sum(p["wanted"] for p in phones)
        if server.get("memory") and (busy + len(variants)) * api.PHONE_MEMORY > server["memory"]:
            raise UserError("На сервере не хватит памяти. Выключи лишние телефоны или выбери меньше")
        if server["disk_free"] < (5 + 3 * len(variants)) * 1024 ** 3:
            raise UserError("На сервере мало места на диске")
        free = [x["id"] for x in pool.listing() if not x["phones"]] if proxied else []
        if proxied and len(free) < len(variants):
            raise UserError(f"Свободных прокси {len(free)}, а телефонов {len(variants)}")
        key = secrets.token_hex(4)
        if (DIR / key).exists() or any(p["name"].startswith(f"check-{key}-") for p in phones):
            raise UserError("Имя проверки занято. Повторите запуск")
        report = {"id": key, "file": file, "time": int(time.time()), "minutes": minutes, "state": "running", "app": None, "version": None, "proxied": proxied,
                  "phones": [{"name": f"check-{key}-{i + 1}", "variant": v, "title": VARIANTS[v][0], "locale": VARIANTS[v][3] or locale, "proxy": free[i] if proxied else None,
                              "state": "ждёт", "error": None, "result": None, "sites": []} for i, v in enumerate(variants)]}
        (DIR / key).mkdir(parents=True, mode=0o700)
        write(report)
        stop.clear()
        now.update(report)
    for old in [r for r in everything() if r["state"] != "running"][KEPT - 1:]:
        shutil.rmtree(DIR / old["id"], ignore_errors=True)
    try:
        threading.Thread(target=work, args=(report,), daemon=True).start()
    except RuntimeError:
        with guard:
            now.clear()
            write(report | {"state": "failed"})
        raise UserError("Не удалось запустить проверку") from None
    return {"id": key}


def work(report):
    try:
        with ThreadPoolExecutor(5) as workers:
            booting = {p["name"] for p in report["phones"]}
            list(workers.map(lambda p: one(report, p, booting), report["phones"]))
        failed = all(p["error"] and not p["result"] for p in report["phones"])
        report["state"] = "stopped" if stop.is_set() else "failed" if failed else "done"
    except Exception as e:
        print(f"check {report['id']}: {e!r}", flush=True)
        report["state"] = "failed"
    finally:
        try:
            write(report)
        finally:
            with guard:
                now.clear()   # even with a full disk the next check has to be possible


def one(report, p, booting):
    def step(text):
        if stop.is_set():
            raise UserError("Остановлено")
        p["state"] = text
        write(report)
    name = p["name"]
    created = False
    try:
        step("создаётся")
        _, screen, wanted, _ = VARIANTS[p["variant"]]
        proxy = dict(pool.get(p["proxy"])["proxy"]) if p["proxy"] else None
        with device.lock(name):
            core.create(name, proxy, core.images.versions()[0], False, False, False, screen)
            created = True
            # Only a successfully created temporary phone can ever be removed by this report.
            (device.folder(name) / "temporary-check").write_text(report["id"])
            meta.change(name, {"group": "Проверка", "note": f"Временный, проверка {report['file']}"} | ({"locale": p["locale"]} if p["locale"] else {}))
        step("запускается")
        wait_ready(name, p["locale"])
        booting.discard(name)
        device.direct.add(name)
        step("ждёт остальных")   # a phone that starts breaks the connection to its neighbours
        while booting and not stop.wait(1):
            pass
        step("ставится приложение")
        before = device.steady(name, lambda: installed(name))
        device.steady(name, lambda: library.install(name, report["file"]))
        fresh = device.steady(name, lambda: installed(name)) - before
        if len(fresh) != 1:
            raise UserError("Не понятно, какое приложение поставилось")
        app = fresh.pop()[1]
        version = re.search(r"versionName=(\S+)", device.adb(name, "shell", f"dumpsys package {app} | grep -m1 versionName; true").decode("utf-8", "replace"))
        report["app"], report["version"] = app, version[1] if version else None
        if wanted:
            device.steady(name, lambda: core.act(name, {"action": "conditions", "set": wanted}))
        step("обходит приложение")
        with device.lock(name):
            traffic.switch(name, True)
        shots = DIR / report["id"] / name
        shots.mkdir(exist_ok=True)
        walk = crawler.Walk(name, app, report["minutes"] * 60, lambda i, png: (shots / f"{i}.png").write_bytes(png), stop.is_set)
        try:
            p["result"] = walk.go()
        except (UserError, api.ApiError) as e:
            p["result"], p["error"] = walk.report() if walk.screens else None, str(e)
        p["sites"] = sites(name, app)
        if p["result"] and not p["result"]["screens"] and not stop.is_set() and not p["error"]:
            p["error"] = "Не удалось получить экраны приложения. Проверьте запуск и разрешения"
        p["state"] = "остановлен" if stop.is_set() else "готово" if not p["error"] else "не закончил"
    except (UserError, api.ApiError, OSError, ValueError, KeyError) as e:
        stage = "" if stop.is_set() else f"{p['state']}: "
        p["state"], p["error"] = "остановлен" if stop.is_set() else "не получилось", stage + str(e)
    finally:
        booting.discard(name)
        try:
            write(report)
        finally:
            if created:
                try:
                    if not remove_phone(name, report["id"]):
                        p["error"] = "Не удалось удалить временный телефон. Проверьте его вручную"
                finally:
                    device.direct.discard(name)


def installed(name):
    """(place, package); every installation gets a new place."""
    lines = device.adb(name, "shell", "pm list packages -3 -f").decode("utf-8", "replace").splitlines()
    return {(m[1], m[2]) for line in lines if (m := re.fullmatch(r"package:(.+)=([A-Za-z0-9_.]+)", line.strip()))}


def wait_ready(name, locale):
    """Ready means also: the language is set, which takes one more restart."""
    end = time.monotonic() + 1200
    while time.monotonic() < end and not stop.is_set():
        found = next((x for x in device.phones() if x["name"] == name), None)
        if not found:
            raise UserError("Телефон удалили во время проверки")
        if found["ready"]:
            core.maintain(name)
            with device.lock(name):
                mark = device.STATE / name / "settings"
                if device.find(name)["ready"] and (not locale or mark.exists() and json.loads(mark.read_text()).get("locale") == locale):
                    return
        stop.wait(2)
    if stop.is_set():
        raise UserError("Остановлено")
    raise UserError("Телефон не запустился за 20 минут")


def sites(name, app):
    """Where the app connected to. A help, not a reason to fail the check."""
    try:
        with device.lock(name):
            traffic.stop(name)
            rows = traffic.view(name)
        return sorted({str(r["host"]) for r in rows if r["app"] == app})[:100]
    except Exception as e:
        print(f"sites of {name}: {e!r}", flush=True)
        return []


def remove_phone(name, key):
    if not ID.fullmatch(key) or not re.fullmatch(f"check-{key}-[1-5]", name):
        return False
    for _ in range(3):
        try:
            with device.lock(name):
                if any(x["name"] == name for x in device.phones()):
                    mark = device.STATE / name / "temporary-check"
                    if not mark.is_file() or mark.read_text() != key:
                        return False
                    core.delete(name)
            return True
        except (UserError, OSError) as e:
            print(f"removing {name}: {e!r}", flush=True)
            time.sleep(2)
    return False


def recover():
    """The panel was restarted during a check: its phones are not needed any more."""
    for report in everything():
        if report["state"] == "running":
            for p in report["phones"]:
                remove_phone(p["name"], report["id"])
                if not p["result"]:
                    p["state"], p["error"] = "не получилось", "Панель перезапустили во время проверки"
            write(report | {"state": "failed"})


def remove(key):
    if now.get("id") == key:
        raise UserError("Проверка ещё идёт, сначала останови её")
    shutil.rmtree(folder(key))


def shot(key, phone, number):
    path = folder(key) / phone / f"{number}.png"
    if not any(p["name"] == phone for p in read(key)["phones"]) or not path.is_file():
        raise UserError("Такого снимка нет")
    return path.read_bytes()


def page(key):
    """The whole report as one file, to send to a developer."""
    r, e = read(key), lambda x: html.escape(str(x))
    out = [f"<!doctype html><html lang=ru><meta charset=utf-8><meta name=viewport content='width=device-width'><title>Проверка {e(r['file'])}</title><style>body{{font:15px/1.5 system-ui,sans-serif;max-width:1100px;margin:auto;padding:24px}}"
           ".s{display:flex;flex-wrap:wrap;gap:14px}figure{margin:0;width:180px}img{width:100%;border:1px solid #ccc;border-radius:8px}figcaption{font-size:12px;overflow-wrap:anywhere}.c{background:#ffe3d6;padding:10px 14px;border-radius:8px;margin:8px 0;overflow-wrap:anywhere}</style>",
           f"<h1>{e(r['file'])}</h1><p>{e(r['app'] or '')} {e(r['version'] or '')}, {time.strftime('%d.%m.%Y %H:%M', time.localtime(r['time']))}. Обход по {r['minutes']} мин. Облачные телефоны без видеокарты: скорость графики здесь не показательна.</p>"]
    for p in r["phones"]:
        x = p["result"]
        out.append(f"<h2>{e(p['title'])}</h2><p>{e(p['state'])}{': ' + e(p['error']) if p['error'] else ''}</p>")
        if not x:
            continue
        out.append(f"<p>Запуск {x['start'] / 1000:.1f} с, память до {x['memory'] // 1024} МБ, экранов {len(x['screens'])}, действий {x['steps']}.</p>")
        for c in x["crashes"]:
            out.append(f"<div class=c><b>{'Вылет' if c['kind'] == 'crash' else 'Зависание'}</b>: {e(c['reason'])}<br>Перед этим: {e(' → '.join(c['steps']) or 'только запуск')}</div>")
        if x["issues"]:
            out.append("<ul>" + "".join(f"<li>{ISSUES[i['kind']]}: {e(i['what'])}{' (%d×%d dp)' % tuple(i['size']) if i['size'] else ''}, экран {i['screen'] + 1}</li>" for i in x["issues"]) + "</ul>")
        if p["sites"]:
            out.append(f"<p>IP-адреса приложения · {e(', '.join(p['sites']))}</p>")
        out.append("<div class=s>")
        for i, s in enumerate(x["screens"]):
            path = DIR / key / p["name"] / f"{i}.png"
            if path.is_file():
                out.append(f"<figure><img src='data:image/png;base64,{base64.b64encode(path.read_bytes()).decode()}'><figcaption>{i + 1}. {e(s['title'])}<br>{e(s['after'])}</figcaption></figure>")
        out.append("</div>")
    return "".join(out).encode()
