"""Cold storage for stopped phones. A verified snapshot is never consumed on restore."""
import fcntl
import json
import os
import platform
import secrets
import shutil
import subprocess
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
from pathlib import Path

import device
import device_profiles
import meta
import proxies
import screens
from archive_storage import (DATA, NAME, ArchiveError, S3, Store, checksum, encoded, s3_error,
                            settings, shown, sync, write)

ROOT = Path(__file__).resolve().parent / "archive"
RESERVE = 128 * 1024**2
TAR = ["tar", "--numeric-owner", "--xattrs", "--xattrs-include=*", "--acls", "--selinux", "--sparse"]
ACTIONS = {"archive": "архивировал телефон", "restore": "восстановил телефон", "delete": "удалил архив"}
PUBLIC = ("id", "name", "created", "size", "original", "storage", "android", "google", "root",
          "certs", "screen", "port", "proxy", "country", "sha256", "version", "device")


def require_space(folder, total):
    if shutil.disk_usage(folder).free < total + RESERVE:
        raise ArchiveError("Недостаточно места на сервере для временной копии")


def check_volume(root, *folders):
    # Check before archiving too. Never discard the only live copy if restore cannot run here.
    volume = root.stat().st_dev
    if any(p.stat().st_dev != volume for p in folders):
        raise ArchiveError("Для атомарного восстановления нужны папки на одном разделе")


def _run(*command):
    prefix = ["nice", "-n", "10"] if shutil.which("nice") else []
    subprocess.run([*prefix, *command], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=3600)


def pack(path, name, proxy):
    info = path.parent / "proxy.json"
    write(info, encoded(proxy))
    try:
        # Capture Android as-is, including absolute symlinks. Never dereference them.
        _run(*TAR, "-I", "zstd -T2 -3", "-cf", str(path),
             "-C", str(device.DATA.parent), "data/" + name,
             "-C", str(device.STATE.parent), "state/" + name,
             "-C", str(info.parent), info.name)
    finally:
        info.unlink(missing_ok=True)
    path.chmod(0o600)
    sync(path)
    _run("zstd", "-tq", str(path))
    _run("tar", "-I", "zstd", "-tf", str(path))


def unpack(path, staging, name):
    _run(*TAR, "--same-owner", "--same-permissions", "-I", "zstd", "-xf", str(path), "-C", str(staging))
    for folder in (staging / "data" / name, staging / "state" / name):
        if not folder.is_dir() or folder.is_symlink() or folder.parent.is_symlink():
            raise ArchiveError("В архиве отсутствуют данные телефона")
    state = staging / "state" / name
    if not (state / "id").is_file() or (state / "id").is_symlink():
        raise ArchiveError("В архиве отсутствует идентификатор телефона")
    (state / "on").unlink(missing_ok=True)
    return json.loads((staging / "proxy.json").read_bytes())


def inspect(name):
    fields = "{{.Id}} {{.Image}} {{.Config.Image}} {{.State.Status}}"
    identity, image, tag, status = proxies.run(["docker", "inspect", "--type", "container",
                                                "--format", fields, "cp-" + name]).decode().split()
    if status != "exited":
        raise ArchiveError("Архивация возможна только после полной остановки телефона")
    return identity, image, tag


def container_id(name):
    return proxies.run(["docker", "ps", "-aq", "--no-trunc", "--filter",
                        f"name=^/cp-{name}$"]).decode().strip()


def vacant(name):
    if container_id(name) or any(os.path.lexists(p / name) for p in (device.DATA, device.STATE)):
        raise ArchiveError("Уже есть телефон или данные с таким именем. Замена запрещена")


class Service:
    def __init__(self, *, create_lock, turn_off, launch, image_for, ports, leased, report, root=ROOT):
        self.create_lock = create_lock
        self.turn_off = turn_off
        self.launch = launch
        self.image_for = image_for
        self.ports = tuple(ports)
        self.leased = leased
        self.report = report
        self.store = Store(root)
        self.guard = threading.RLock()
        self.pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="archive")
        self.jobs = {}
        self._load_jobs()

    def _load_jobs(self):
        """Keep enough history to show an interrupted operation after a panel restart."""
        try:
            saved = json.loads((self.store.path / "jobs.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return
        if not isinstance(saved, list):
            return
        for item in saved[:100]:
            if not isinstance(item, dict) or not isinstance(item.get("name"), str):
                continue
            job = {k: item.get(k) for k in ("name", "action", "stage", "started", "error", "id")}
            job["busy"] = False
            if item.get("busy"):
                job["stage"] = "Ошибка"
                job["error"] = ("Операция была прервана перезапуском панели. "
                                "Проверьте Docker и каталоги data/state перед повтором")
            self.jobs[job["name"]] = job

    def _persist(self):
        with self.guard:
            rows = [dict(j) for j in self.jobs.values()][-100:]
        try:
            self.store.prepare()
            write(self.store.path / "jobs.json", encoded(rows))
        except (OSError, ArchiveError):
            pass

    def busy(self, name):
        with self.guard:
            return self.jobs.get(name, {}).get("busy", False)

    def check_name(self, name):
        if self.busy(name) or any(a["name"] == name for a in self.store.items()):
            raise ArchiveError("Имя занято архивом. Восстановите телефон или удалите его копии")

    def list(self, admin=False):
        cfg = self.store.config()
        live = {p["name"] for p in device.phones()}
        with self.guard:
            jobs = sorted((j.copy() for j in self.jobs.values()), key=lambda j: -j["started"])
            items = []
            for item in self.store.items():
                folder = self.store.path / item["id"]
                items.append({**{k: item.get(k) for k in PUBLIC}, "title": item.get("title", item["name"]),
                              "active": item["name"] in live,
                              "restored": (folder / "restored").exists()})
        return {"archives": sorted(items, key=lambda a: -a["created"]), "jobs": jobs,
                "storage": cfg["storage"], "s3": bool(cfg["bucket"]),
                **({"settings": shown(cfg)} if admin else {})}

    def _audit(self, actor, action, name):
        # A logging failure must never undo a committed snapshot or launch.
        with suppress(Exception):
            self.report(actor, action, name)

    def submit(self, body, actor, admin=False):
        if not isinstance(body, dict) or not isinstance(body.get("action"), str):
            raise ArchiveError("Укажите действие с архивом")
        action = body["action"]
        if action in ("configure", "test"):
            if not admin:
                raise ArchiveError("Только администратор может настроить архив")
            previous = self.store.config()
            # A masked secret from the settings dialog means "keep the saved one".
            incoming = dict(body)
            if incoming.get("access_key_id") and not incoming.get("secret_access_key"):
                incoming["secret_access_key"] = previous["secret_access_key"]
            cfg = settings(incoming)
            if action == "test":
                try:
                    S3(cfg).test()
                except ArchiveError:
                    raise
                except Exception as exc:
                    raise ArchiveError(s3_error(exc)) from None
                self._audit(actor, "проверил подключение к S3", "")
            else:
                self.store.save(cfg)
                self._audit(actor, "изменил настройки архива", "")
            return {"ok": True}
        if action not in ACTIONS:
            raise ArchiveError("Нет такого действия с архивом")

        if action == "archive":
            cfg = self.store.config()
            storage = body.get("storage", cfg["storage"])
            if storage not in ("local", "s3") or (storage == "s3" and not cfg["bucket"]):
                raise ArchiveError("Хранилище не настроено")
            names = body.get("names", [body.get("name")])
            if (not isinstance(names, list) or not 1 <= len(names) <= len(self.ports)
                    or not all(isinstance(n, str) and NAME.fullmatch(n) for n in names)
                    or len(set(names)) != len(names)):
                raise ArchiveError("Проверьте список телефонов")
            phones = {p["name"]: p["id"] for p in device.phones()}
            if any(n not in phones for n in names):
                raise ArchiveError("Одного из выбранных телефонов уже нет")
            params = {name: {"storage": storage, "config": cfg, "identity": phones[name]} for name in names}
        else:
            item = self.store.get(body.get("id"))
            if action == "restore" and item["root"] and not admin:
                raise ArchiveError("Восстановить телефон с Root может только администратор")
            params = {item["name"]: {"id": item["id"],
                                     "allow_proxy_change": body.get("allow_proxy_change") is True}}
        if any(self.leased(n) for n in params):
            raise ArchiveError("Сначала освободите занятые по API телефоны")
        with self.guard:
            if any(self.busy(n) for n in params):
                raise ArchiveError("Для этого телефона уже запущено задание")
            for name, args in params.items():
                self.jobs[name] = dict(name=name, action=action, stage="В очереди", busy=True,
                                       started=time.time(), error="", id=args.get("id"))
                self.pool.submit(self._work, actor, action, name, args)
            self._persist()
        return {"ok": True, "queued": len(params)}

    def _stage(self, name, message):
        with self.guard:
            self.jobs[name]["stage"] = message
        self._persist()

    def _work(self, actor, action, name, args):
        error = ""
        try:
            self.store.prepare()
            lock = os.open(self.store.path, os.O_RDONLY)
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                with device.lock(name):
                    if self.leased(name):
                        raise ArchiveError("Телефон занят по API")
                    if action == "archive":
                        self._archive(name, **args)
                    else:
                        item = self.store.get(args["id"])
                        if action == "restore":
                            self._restore(item, allow_proxy_change=args.get("allow_proxy_change") is True)
                        else:
                            self._stage(name, "Удаление копии")
                            self.store.delete(item)
            finally:
                os.close(lock)
        except ArchiveError as e:
            error = str(e)
        except proxies.UserError as e:
            # These messages are written for the operator (bad command, missing
            # proxy interface, etc.) and may explain a restore failure.
            error = str(e)
        except Exception as e:
            # SDK, proxy and subprocess errors can contain credentials. Do not copy them into the API.
            error = f"Сбой на этапе «{self.jobs[name]['stage']}» ({type(e).__name__})"
        with self.guard:
            self.jobs[name].update(busy=False, error=error, stage="Ошибка" if error else "Готово")
            finished = [j for j in self.jobs.values() if not j["busy"]]
            for j in sorted(finished, key=lambda j: -j["started"])[100:]:
                self.jobs.pop(j["name"])
        self._persist()
        self._audit(actor, (ACTIONS[action] if not error else f"ошибка архива ({action}) · {error}"), name)

    def _archive(self, name, storage, config, identity):
        self._stage(name, "Проверка телефона")
        phone = device.find(name)
        if phone["id"] != identity or phone["state"] not in ("running", "exited"):
            raise ArchiveError("Дождитесь загрузки телефона и повторите попытку")
        data, state = device.DATA / name, device.STATE / name
        if not all(p.is_dir() and not p.is_symlink() for p in (data, state)):
            raise ArchiveError("Не все данные телефона доступны для архивирования")
        check_volume(self.store.path, data, state, device.DATA, device.STATE)
        proxy = proxies.saved(phone["port"])
        if storage == "s3":
            S3(config)  # Fail on missing SDK before taking the phone offline.
        self._stage(name, "Выключение")
        try:
            self.turn_off(name)
            container, image, tag = inspect(name)
            self._stage(name, "Проверка места")
            original = sum(int(proxies.run(["du", "-sk", str(p)], timeout=900).split()[0]) * 1024
                           for p in (data, state))
            require_space(self.store.path, original)
            with tempfile.TemporaryDirectory(dir=self.store.path) as work:
                staging = Path(work) / "snapshot"
                staging.mkdir(mode=0o700)
                path = staging / DATA
                self._stage(name, "Сжатие и проверка")
                pack(path, name, proxy)
                item = dict(version=1, id=secrets.token_hex(16), name=name, created=time.time(),
                            original=original, size=path.stat().st_size, sha256=checksum(path),
                            storage=storage, image=image, tag=tag, arch=platform.machine(),
                            screen=phone["screen"]["id"], proxy=bool(proxy),
                            country=proxies.country_of(proxy) if proxy else None,
                            device=device_profiles.public(name),
                            **{k: phone[k] for k in ("android", "google", "root", "certs", "port")})
                item["title"] = meta.read(name).get("title", name)
                if storage == "s3":
                    item["target"] = {k: config[k] for k in ("bucket", "prefix", "region", "endpoint")}
                self._stage(name, "Запись и чтение из S3" if storage == "s3" else "Сохранение на сервере")
                self.store.publish(staging, item)
            self._stage(name, "Освобождение порта")
            with self.create_lock:
                if inspect(name)[0] != container or self.leased(name):
                    raise ArchiveError("Телефон изменился. Копия сохранена, исходные данные оставлены")
                try:
                    proxies.clear(phone["port"])
                    proxies.run(["docker", "rm", container])
                except Exception:
                    if proxy:
                        proxies.apply(phone["port"], proxy)
                    raise
                device.addresses.pop(name, None)
                device.used.pop(name, None)
                self._stage(name, "Удаление исходных данных после проверки")
                for folder in (data, state):
                    shutil.rmtree(folder)
        except Exception:
            # Restart a previously wanted phone only if its container still exists.
            if phone["wanted"] and state.is_dir() and container_id(name):
                (state / "on").touch()
            raise

    def _image(self, item):
        if item["arch"] != platform.machine():
            raise ArchiveError("Архив сделан на сервере с другой архитектурой процессора")
        try:
            proxies.run(["docker", "image", "inspect", "--format", "{{.Id}}", item["image"]])
            return item["image"]
        except proxies.UserError:
            # Custom images are reproducible through the same builder as normal creation.
            # Docker create pulls missing base images automatically.
            return self.image_for(item["android"], item["google"], item["root"])

    def _port(self, item):
        used = {p["port"] for p in device.phones()}
        for port in (item["port"], *self.ports):
            if port in self.ports and port not in used:
                return port
        raise ArchiveError("Нет свободного порта для восстановления")

    def _restore(self, item, allow_proxy_change=False):
        name = item["name"]
        self._stage(name, "Проверка имени и порта")
        vacant(name)
        self._port(item)
        screens.get(item["screen"])
        for parent in (device.DATA, device.STATE):
            parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        check_volume(self.store.path, device.DATA, device.STATE)
        require_space(self.store.path, item["original"] + (item["size"] if item["storage"] == "s3" else 0))
        with tempfile.TemporaryDirectory(dir=self.store.path) as work:
            staging = Path(work)
            self._stage(name, "Загрузка и проверка S3" if item["storage"] == "s3" else "Проверка SHA-256")
            path = self.store.fetch(item, staging)
            self._stage(name, "Распаковка")
            proxy = unpack(path, staging, name)
            if proxy:
                self._stage(name, "Проверка прокси")
                try:
                    seen = proxies.check_direct(proxy)
                except Exception:
                    seen = None
                if not seen:
                    raise ArchiveError("Прокси архива сейчас не отвечает. Восстановление остановлено, данные не изменены")
                want = item.get("country")
                got = seen.get("country")
                if want and got and got != want and not allow_proxy_change:
                    raise ArchiveError(
                        f"Страна прокси изменилась: было {want}, стало {got}. "
                        "Восстановление остановлено; подтвердите смену IP, чтобы продолжить")
            self._stage(name, "Подготовка образа Android")
            image = self._image(item)
            self._stage(name, "Подключение прокси")
            with self.create_lock:
                vacant(name)
                port = self._port(item)
                if self.leased(name):
                    raise ArchiveError("Телефон занят по API")
                moved = []
                launching = False
                try:
                    proxies.clear(port)
                    if proxy:
                        proxies.apply(port, proxy)
                    self._stage(name, "Создание контейнера")
                    for parent in (device.DATA, device.STATE):
                        dest = parent / name
                        (staging / parent.name / name).rename(dest)
                        moved.append(dest)
                    launching = True
                    self.launch(name, port, item["android"], item["google"], item["root"],
                                item["certs"], image, item["screen"])
                except Exception:
                    if launching:
                        (device.STATE / name / "on").unlink(missing_ok=True)
                        partial = container_id(name)
                        if partial:
                            proxies.run(["docker", "rm", partial])
                    for dest in reversed(moved):
                        dest.rename(staging / dest.parent.name / name)
                    proxies.clear(port)
                    raise
            write(self.store.path / item["id"] / "restored", encoded(time.time()))
