"""Apply the /proc files that belong to the phone's frozen device profile.

The files are re-created after every Android boot because bind mounts belong to the
container instance.  This is only what applications can read as files: sysinfo, uname,
ABI, SELinux and hardware-backed attestation are intentionally left unchanged.  The SoC
properties (`ro.hardware`, `ro.board.platform`, `ro.soc.*`) are set separately with
resetprop after boot, followed by one framework restart.
"""
import base64
import json
import shlex
import time

import device
import device_profiles
from proxies import UserError, run

WORK = "/data/local/tmp/.cp-id"
STATUS = "spoof.json"
RESETPROP = "/data/local/tmp/resetprop"
RESETPROP_BIN = device.HERE / "resetprop"


class IdentityError(UserError):
    """The SoC properties could not be applied; do not restart the framework."""


def _files(profile):
    proc = profile["proc"]
    chip = device_profiles.chip_source(profile)
    total = int(chip["ram_kb"])
    mem = (f"MemTotal:        {total} kB\n"
           f"MemFree:         {max(65536, total // 7)} kB\n"
           f"MemAvailable:    {max(131072, total // 2)} kB\n"
           "Buffers:           45678 kB\n"
           f"Cached:          {max(131072, total // 3)} kB\n"
           "SwapCached:            0 kB\n"
           "SwapTotal:             0 kB\n"
           "SwapFree:              0 kB\n"
           "Shmem:             123456 kB\n")
    version = f"Linux version {proc['kernel']}\n"
    cores = []
    for i in range(int(chip["cpu_count"])):
        cores.append(
            f"processor\t: {i}\n"
            "BogoMIPS\t: 38.40\n"
            "Features\t: fp asimd evtstrm aes pmull sha1 sha2 crc32 atomics fphp asimdhp cpuid asimdrdm lrcpc dcpop asimddp\n"
            f"CPU implementer\t: {chip['cpu_implementer']}\n"
            "CPU architecture: 8\n"
            f"CPU variant\t: {chip['cpu_variant']}\n"
            f"CPU part\t: {chip['cpu_part']}\n"
            "CPU revision\t: 0\n\n")
    cpu = "".join(cores) + f"Hardware\t: {chip['soc']}\n\n"
    return mem, version, cpu


def _write(name, profile):
    mem, version, cpu = _files(profile)
    chip = device_profiles.chip_source(profile)
    hardware_line = f"Hardware\t: {chip['soc']}"
    files = {"meminfo": mem, "version": version, "cpuinfo": cpu}
    script = f"mkdir -p {WORK}; "
    for key, value in files.items():
        encoded = base64.b64encode(value.encode()).decode()
        # base64 works in toybox since Android 6; the text never goes through a shell.
        script += (f"echo {encoded} | base64 -d > {WORK}/{key}; "
                   f"chmod 644 {WORK}/{key}; ")
    script += (
        f"grep -q 'MemTotal:        {int(chip['ram_kb'])} kB' /proc/meminfo || "
        f"toybox mount -o bind {WORK}/meminfo /proc/meminfo; "
        f"grep -q 'Linux version {profile['proc']['kernel'].split()[0]}' /proc/version || "
        f"toybox mount -o bind {WORK}/version /proc/version; "
        f"grep -Fq -- {shlex.quote(hardware_line)} /proc/cpuinfo || "
        f"toybox mount -o bind {WORK}/cpuinfo /proc/cpuinfo; "
        "echo '----CP-MEM----'; head -n 1 /proc/meminfo; "
        "echo '----CP-VER----'; head -n 1 /proc/version; "
        "echo '----CP-CPU----'; grep -m 1 '^Hardware' /proc/cpuinfo; true"
    )
    return device.as_root(name, script, timeout=90)


def _getprop(name, key):
    return device.as_root(name, f"getprop {shlex.quote(key)}", timeout=30).decode().strip()


def _install_resetprop(name):
    if not RESETPROP_BIN.is_file():
        raise IdentityError("Нет бинарника resetprop")
    # docker cp walks /dev on the target container; on proxied redroid /dev/tun is
    # read-only and breaks it.  A stdin copy bypasses that misbehaviour entirely.
    run(["docker", "exec", "-i", f"cp-{name}", "/system/bin/sh", "-c",
         f"cat > {RESETPROP}"], input=RESETPROP_BIN.read_bytes(), timeout=60)
    device.as_root(name, f"chmod 755 {RESETPROP}", timeout=30)


def _remove_resetprop(name):
    """Keep only the applied properties, not the helper binary, on the phone."""
    device.as_root(name, f"rm -f {RESETPROP}", timeout=30)


def _apply_chip_identity(name, profile):
    """Set per-SoC ro.* properties with Magisk's resetprop, then restart the framework.

    ro.hardware cannot be passed as a redroid boot argument: gralloc/HWC need the
    original redroid value at init.  The already-started HALs survive one framework
    restart, which is what makes Build.HARDWARE show the profile's real SoC.
    Never restart unless resetprop actually changed the value (loop guard).
    """
    want = device_profiles.chip_props(profile)
    if all(_getprop(name, key) == value for key, value in want.items()):
        # Also clean leftovers from builds that kept resetprop after applying.
        _remove_resetprop(name)
        return False
    _install_resetprop(name)
    script = "; ".join(
        f"{RESETPROP} -n {shlex.quote(key)} {shlex.quote(value)}"
        for key, value in want.items()
    ) + "; true"
    device.as_root(name, script, timeout=90)
    bad = [key for key, value in want.items() if _getprop(name, key) != value]
    if bad:
        raise IdentityError("resetprop не применил: " + ", ".join(bad))
    # The changed properties live in the property area, so the helper can go
    # before the framework restart. This removes an unnecessary root artifact.
    _remove_resetprop(name)
    device.as_root(name, "stop; sleep 1; start", timeout=60)
    time.sleep(4)
    deadline = time.time() + 90
    while time.time() < deadline:
        if device.booted(name):
            break
        time.sleep(3)
    else:
        raise IdentityError("Framework не загрузился после смены свойств чипа")
    bad = [key for key, value in want.items() if _getprop(name, key) != value]
    if bad:
        raise IdentityError("Свойства чипа сбросились после перезапуска: " + ", ".join(bad))
    return True


def _status_path(name):
    return device.folder(name) / STATUS


def _save_status(name, **data):
    path = _status_path(name)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def status(name):
    try:
        return json.loads(_status_path(name).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"state": "не применялась"}


def ensure(name, force=False):
    """Apply once per boot; returns True if the files were applied this call."""
    profile = device_profiles.load(name)
    if not profile:
        return False
    chip = device_profiles.chip_source(profile)
    try:
        out = _write(name, profile).decode("utf-8", "replace")
    except (UserError, OSError) as exc:
        _save_status(name, state="ошибка", error=str(exc)[:300], at=int(time.time()))
        raise
    # Check the lines that were actually mounted from a fresh read.
    mem_ok = f"MemTotal:        {int(chip['ram_kb'])} kB" in out
    ver_ok = f"Linux version {profile['proc']['kernel'].split()[0]}" in out
    cpu_ok = f"Hardware\t: {chip['soc']}" in out
    if not (mem_ok and ver_ok and cpu_ok):
        _save_status(name, state="ошибка", error="Файлы не подтвердились после монтирования", at=int(time.time()))
        raise UserError("Не удалось применить /proc-подмену")
    try:
        _apply_chip_identity(name, profile)
    except (UserError, OSError) as exc:
        _save_status(name, state="ошибка", error=str(exc)[:300], at=int(time.time()))
        raise
    _save_status(name, state="применена", id=profile.get("id"), at=int(time.time()))
    return True


def forget(name):
    _status_path(name).unlink(missing_ok=True)
