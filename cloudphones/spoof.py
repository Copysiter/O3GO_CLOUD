"""Apply the /proc files that belong to the phone's frozen device profile.

The files are re-created after every Android boot because bind mounts belong to the
container instance.  This is only what applications can read as files: sysinfo, uname,
ABI, SELinux and hardware-backed attestation are intentionally left unchanged.
"""
import base64
import json
import shlex
import time

import device
import device_profiles
from proxies import UserError

WORK = "/data/local/tmp/.cp-id"
STATUS = "spoof.json"


def _files(profile):
    proc = profile["proc"]
    total = int(proc["mem_total_kb"])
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
    for i in range(int(proc["cpu_count"])):
        cores.append(
            f"processor\t: {i}\n"
            "BogoMIPS\t: 38.40\n"
            "Features\t: fp asimd evtstrm aes pmull sha1 sha2 crc32 atomics fphp asimdhp cpuid asimdrdm lrcpc dcpop asimddp\n"
            "CPU implementer\t: 0x51\n"
            "CPU architecture: 8\n"
            "CPU variant\t: 0x4\n"
            "CPU part\t: 0x001\n"
            "CPU revision\t: 1\n\n")
    cpu = "".join(cores) + f"Hardware\t: {proc['soc']}\n\n"
    return mem, version, cpu


def _write(name, profile):
    mem, version, cpu = _files(profile)
    files = {"meminfo": mem, "version": version, "cpuinfo": cpu}
    script = f"mkdir -p {WORK}; "
    for key, value in files.items():
        encoded = base64.b64encode(value.encode()).decode()
        # base64 works in toybox since Android 6; the text never goes through a shell.
        script += (f"echo {encoded} | base64 -d > {WORK}/{key}; "
                   f"chmod 644 {WORK}/{key}; ")
    script += (
        f"grep -q 'MemTotal:        {int(profile['proc']['mem_total_kb'])} kB' /proc/meminfo || "
        f"toybox mount -o bind {WORK}/meminfo /proc/meminfo; "
        f"grep -q 'Linux version {profile['proc']['kernel'].split()[0]}' /proc/version || "
        f"toybox mount -o bind {WORK}/version /proc/version; "
        f"grep -Fq -- {shlex.quote(profile['proc']['soc'])} /proc/cpuinfo || "
        f"toybox mount -o bind {WORK}/cpuinfo /proc/cpuinfo; "
        "echo '----CP-MEM----'; head -n 1 /proc/meminfo; "
        "echo '----CP-VER----'; head -n 1 /proc/version; "
        "echo '----CP-CPU----'; grep -m 1 '^Hardware' /proc/cpuinfo; true"
    )
    return device.as_root(name, script, timeout=90)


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
    try:
        out = _write(name, profile).decode("utf-8", "replace")
    except (UserError, OSError) as exc:
        _save_status(name, state="ошибка", error=str(exc)[:300], at=int(time.time()))
        raise
    # Check the lines that were actually mounted from a fresh read.
    mem_ok = f"MemTotal:        {int(profile['proc']['mem_total_kb'])} kB" in out
    ver_ok = f"Linux version {profile['proc']['kernel'].split()[0]}" in out
    cpu_ok = f"Hardware\t: {profile['proc']['soc']}" in out
    if not (mem_ok and ver_ok and cpu_ok):
        _save_status(name, state="ошибка", error="Файлы не подтвердились после монтирования", at=int(time.time()))
        raise UserError("Не удалось применить /proc-подмену")
    _save_status(name, state="применена", id=profile.get("id"), at=int(time.time()))
    return True


def forget(name):
    _status_path(name).unlink(missing_ok=True)
