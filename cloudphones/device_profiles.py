"""Frozen Android identities for controlled test phones.

A profile is deliberately separate from the display geometry (`screens.py`): changing the
screen must never silently turn a phone into another model.  A snapshot written to
`state/<name>/device.json` is the source of truth for that phone and is never rebuilt from
the current tables on restore.  Values are Android boot properties plus the files that
apps read from `/proc`; hardware-backed attestation is outside this module.
"""
import hashlib
import json
import threading
from pathlib import Path

import device
from proxies import UserError

SCHEMA = 1
CHIP_VERSION = 2
ANDROID = "13"
FIELDS = ("brand", "manufacturer", "model", "device", "product", "build_id", "incremental",
          "security_patch", "board", "bootloader", "soc", "cpu_count", "ram_kb", "kernel",
          "build_host", "build_user", "hardware", "board_platform", "soc_manufacturer",
          "soc_model", "cpu_implementer", "cpu_part", "cpu_variant")
PROFILES = {
    "samsung-a04s": {
        "title": "Samsung Galaxy A04s", "android": "13", "brand": "samsung",
        "manufacturer": "samsung", "model": "SM-A047F", "device": "a04s", "product": "a04sxx",
        "build_id": "TP1A.220624.014", "incremental": "A047FXXU6CWF1",
        "security_patch": "2023-06-01", "board": "a04s", "bootloader": "A047FXXU6CWF1",
        "soc": "Samsung EXYNOS 850", "cpu_count": 8, "ram_kb": 3858759,
        "hardware": "exynos850", "board_platform": "exynos850",
        "soc_manufacturer": "Samsung", "soc_model": "exynos850",
        "cpu_implementer": "0x41", "cpu_part": "0xd05", "cpu_variant": "0x1",
        "kernel": "5.15.41-android13-8-00001-gb0b6e1d4c6c7 (kleaf@build-host) (Android (12833971, +pgo, +bolt, +lto, +mlgo, based on r510928) clang version 17.0.4, LLD 17.0.4) #1 SMP PREEMPT Thu Feb 1 00:00:00 UTC 2024",
        "build_host": "abfarm-build", "build_user": "android-build",
    },
    "galaxy-s23": {
        "title": "Samsung Galaxy S23", "android": "13", "brand": "samsung",
        "manufacturer": "samsung", "model": "SM-S911B", "device": "dm3q", "product": "dm3qxeea",
        "build_id": "TP1A.220624.014", "incremental": "S911BXXU2AWF7",
        "security_patch": "2023-06-01", "board": "dm3q", "bootloader": "S911BXXU2AWF7",
        "soc": "Qualcomm Technologies, Inc SM8550", "cpu_count": 8, "ram_kb": 7717519,
        "hardware": "qcom", "board_platform": "kalama",
        "soc_manufacturer": "QTI", "soc_model": "SM8550",
        "cpu_implementer": "0x51", "cpu_part": "0xd4b", "cpu_variant": "0x1",
        "kernel": "5.15.94-android13-8-00002-g6b46e4c52f5d (kleaf@build-host) (Android (12833971, +pgo, +bolt, +lto, +mlgo, based on r510928) clang version 17.0.4, LLD 17.0.4) #1 SMP PREEMPT Thu Jun 1 00:00:00 UTC 2023",
        "build_host": "abfarm-build", "build_user": "android-build",
    },
    "galaxy-a54": {
        "title": "Samsung Galaxy A54", "android": "13", "brand": "samsung",
        "manufacturer": "samsung", "model": "SM-A546B", "device": "a54x", "product": "a54xneea",
        "build_id": "TP1A.220624.014", "incremental": "A546BXXU4AWG1",
        "security_patch": "2023-07-01", "board": "a54x", "bootloader": "A546BXXU4AWG1",
        "soc": "Samsung", "cpu_count": 8, "ram_kb": 7717519,
        "hardware": "s5e8835", "board_platform": "s5e8835",
        "soc_manufacturer": "Samsung", "soc_model": "s5e8835",
        "cpu_implementer": "0x41", "cpu_part": "0xd0b", "cpu_variant": "0x1",
        "kernel": "5.15.94-android13-8-00001-g160abf76d3c5 (kleaf@build-host) (Android (12833971, +pgo, +bolt, +lto, +mlgo, based on r510928) clang version 17.0.4, LLD 17.0.4) #1 SMP PREEMPT Sat Jul 1 00:00:00 UTC 2023",
        "build_host": "abfarm-build", "build_user": "android-build",
    },
    "pixel-7": {
        "title": "Google Pixel 7", "android": "13", "brand": "google",
        "manufacturer": "Google", "model": "Pixel 7", "device": "panther", "product": "panther",
        "build_id": "TQ3A.230901.001", "incremental": "10750268",
        "security_patch": "2023-09-05", "board": "panther", "bootloader": "10750268",
        "soc": "Google Tensor G2", "cpu_count": 8, "ram_kb": 7717519,
        "hardware": "gs201", "board_platform": "gs201",
        "soc_manufacturer": "Google", "soc_model": "gs201",
        "cpu_implementer": "0x41", "cpu_part": "0xd44", "cpu_variant": "0x1",
        "kernel": "5.15.123-android13-4-00007-g4e285f0c417c (build-user@build-host) (Android (12833971, +pgo, +bolt, +lto, +mlgo, based on r510928) clang version 17.0.4, LLD 17.0.4) #1 SMP PREEMPT Tue Sep 5 00:00:00 UTC 2023",
        "build_host": "abfarm-build", "build_user": "android-build",
    },
}
# A screen preset whose model is useful by default.  Other screens stay geometry-only;
# the operator can still choose a separate identity explicitly.
DEFAULT_FOR_SCREEN = {
    "basic": "samsung-a04s",
    "galaxy-s23": "galaxy-s23",
    "galaxy-a54": "galaxy-a54",
    "pixel-7": "pixel-7",
}
guard = threading.RLock()


def _fingerprint(p):
    return (f"{p['brand']}/{p['product']}/{p['device']}:{p['android']}/"
            f"{p['build_id']}/{p['incremental']}:user/release-keys")


def _props(p):
    brand, maker, model = p["brand"], p["manufacturer"], p["model"]
    device_, product = p["device"], p["product"]
    bid, inc, patch = p["build_id"], p["incremental"], p["security_patch"]
    fingerprint = p["fingerprint"]
    flavor = f"{product}-user"
    description = f"{product}-user {p['android']} {bid} {inc} release-keys"
    out = [f"ro.build.id={bid}", f"ro.build.display.id={bid}",
           f"ro.build.version.incremental={inc}", f"ro.build.version.security_patch={patch}",
           "ro.build.type=user", "ro.build.tags=release-keys", f"ro.build.flavor={flavor}",
           f"ro.build.product={device_}", f"ro.build.description={description}",
           f"ro.build.fingerprint={fingerprint}", f"ro.product.board={p['board']}",
           f"ro.bootloader={p['bootloader']}",
           f"ro.build.host={p['build_host']}", f"ro.build.user={p['build_user']}",
           f"ro.build.expect.baseband={inc}", f"gsm.version.baseband={inc}"]
    # Android keeps one identity per partition.  Fill every copy so no partition
    # continues to report redroid.
    for part in ("", "odm.", "product.", "system.", "system_ext.", "vendor.", "vendor_dlkm."):
        out += [f"ro.product.{part}brand={brand}", f"ro.product.{part}manufacturer={maker}",
                f"ro.product.{part}model={model}", f"ro.product.{part}device={device_}",
                f"ro.product.{part}name={product}"]
    for part in ("odm", "product", "system", "system_ext", "vendor", "vendor_dlkm"):
        out += [f"ro.{part}.build.fingerprint={fingerprint}", f"ro.{part}.build.tags=release-keys",
                f"ro.{part}.build.type=user", f"ro.{part}.build.version.incremental={inc}"]
    return out


def _snapshot(profile_id, record):
    p = dict(record)
    p["id"] = profile_id
    p["fingerprint"] = _fingerprint(p)
    p["props"] = _props(p)
    core = {"schema": SCHEMA, "revision": 1, "chip_version": CHIP_VERSION,
            "id": profile_id, "title": p["title"],
            "android": p["android"], **{k: p[k] for k in FIELDS}, "fingerprint": p["fingerprint"],
            "props": p["props"],
            "proc": {"mem_total_kb": p["ram_kb"], "cpu_count": p["cpu_count"], "soc": p["soc"],
                     "kernel": p["kernel"]}}
    raw = json.dumps(core, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
    core["sha256"] = hashlib.sha256(raw).hexdigest()
    return core


def listing(android=None):
    result = []
    for key, record in PROFILES.items():
        if android is not None and record["android"] != android:
            continue
        result.append({"id": key, "title": record["title"], "android": record["android"],
                       "model": record["model"], "soc": record["soc"],
                       "default_for": [s for s, k in DEFAULT_FOR_SCREEN.items() if k == key]})
    return result


def default(android, screen):
    key = DEFAULT_FOR_SCREEN.get(screen)
    return key if key in PROFILES and PROFILES[key]["android"] == android else None


def get(profile_id, android=None):
    if not isinstance(profile_id, str) or profile_id not in PROFILES:
        raise UserError("Такого профиля устройства нет")
    record = PROFILES[profile_id]
    if android is not None and record["android"] != str(android):
        raise UserError("Профиль устройства не подходит для этой версии Android")
    return record


def snapshot(profile_id, android=None):
    return _snapshot(profile_id, get(profile_id, android))


def boot_props(profile):
    return list(profile.get("props", ())) if profile else []


def chip_props(profile):
    """Runtime system properties for the same SoC as the frozen device profile.

    Snapshots frozen before these fields existed still have the full model and
    fingerprint but lack the chip names; fall back to the matching current table row
    only for those newly introduced fields and leave the saved snapshot untouched.
    """
    source = chip_source(profile)
    return {
        "ro.hardware": source["hardware"],
        "ro.boot.hardware": source["hardware"],
        "ro.board.platform": source["board_platform"],
        "ro.soc.manufacturer": source["soc_manufacturer"],
        "ro.soc.model": source["soc_model"],
        "ro.debuggable": "0",
    }


def chip_source(profile):
    """Effective SoC reads for old snapshots, without rewriting their signed file.

    Older snapshots kept the model/fingerprint but had the original placeholder
    chip values.  Chip-version 2 introduced the per-model CPU fields; for those
    older snapshots the current profile table supplies the corrected chip view.
    """
    current = PROFILES.get(profile.get("id"))
    if current and (profile.get("chip_version", 1) < CHIP_VERSION or "hardware" not in profile):
        return current
    return profile


def _file(name):
    return device.folder(name) / "device.json"


def save(name, profile):
    """Write a frozen snapshot once; never rebuild it from the live table on restore."""
    path = _file(name)
    with guard:
        if path.exists():
            raise UserError("Профиль устройства для этого телефона уже закреплён")
        temp = path.with_suffix(".tmp")
        temp.write_text(json.dumps(profile, ensure_ascii=False, sort_keys=True), encoding="utf-8")
        temp.replace(path)


def replace(name, profile):
    path = _file(name)
    with guard:
        temp = path.with_suffix(".tmp")
        temp.write_text(json.dumps(profile, ensure_ascii=False, sort_keys=True), encoding="utf-8")
        temp.replace(path)


def load(name):
    try:
        data = json.loads(_file(name).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict) or data.get("schema") != SCHEMA:
        return None
    return data


def remove(name):
    _file(name).unlink(missing_ok=True)


def public(name):
    data = load(name)
    if not data:
        return None
    return {"id": data.get("id"), "title": data.get("title"), "android": data.get("android"),
            "model": data.get("model"), "manufacturer": data.get("manufacturer"),
            "fingerprint": data.get("fingerprint"), "soc": data.get("soc")}


def verified(name):
    """True when the frozen snapshot still matches its digest.  Does not run Android checks."""
    data = load(name)
    if not data:
        return False
    signed = {k: v for k, v in data.items() if k != "sha256"}
    raw = json.dumps(signed, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(raw).hexdigest() == data.get("sha256")
