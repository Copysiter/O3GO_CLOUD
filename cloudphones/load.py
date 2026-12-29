"""How busy the server and every phone are."""
import os
import shutil
import time
from pathlib import Path

from proxies import run

phones, last = {}, {}
_cgroup_previous = {}


def _docker_stats():
    # Fallback for hosts where the cgroup path differs (for example cgroup v1).
    out = run(["docker", "stats", "--no-stream", "--format", "{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}"]).decode()
    fresh = {}
    for row in out.splitlines():
        name, cpu, memory = row.split("\t")
        if name.startswith("cp-") and cpu.endswith("%"):
            fresh[name[3:]] = {"cpu": round(float(cpu[:-1])), "memory": memory.split(" / ")[0]}
    _cgroup_previous.clear()
    return fresh


def _cgroup_measure():
    """Read the two small cgroup files Docker itself reads; avoids spawning docker stats."""
    out = run(["docker", "ps", "--no-trunc", "--filter", "label=cloudphone.port",
               "--format", "{{.ID}}\t{{.Names}}"]).decode()
    now = time.monotonic()
    fresh = {}
    seen = set()
    for line in out.splitlines():
        if "\t" not in line:
            continue
        cid, container = line.split("\t", 1)
        folder = Path("/sys/fs/cgroup/system.slice") / f"docker-{cid}.scope"
        # Docker's cgroup driver is systemd on supported Ubuntu hosts.  If the path
        # differs, let the caller use the old command rather than inventing values.
        usage = None
        for line_ in (folder / "cpu.stat").read_text().splitlines():
            if line_.startswith("usage_usec "):
                usage = int(line_.split()[1])
                break
        if usage is None:
            raise FileNotFoundError(str(folder / "cpu.stat"))
        memory = int((folder / "memory.current").read_text().strip())
        previous = _cgroup_previous.get(cid)
        cpu = 0
        if previous:
            elapsed = (now - previous[1]) * 1_000_000
            cpu = round(max(0, usage - previous[0]) * 100 / elapsed) if elapsed > 0 else 0
        _cgroup_previous[cid] = (usage, now)
        seen.add(cid)
        if container.startswith("cp-"):
            fresh[container[3:]] = {"cpu": cpu, "memory": f"{memory / 1048576:.1f}MiB"}
    for cid in list(_cgroup_previous):
        if cid not in seen:
            _cgroup_previous.pop(cid, None)
    return fresh


def measure():
    try:
        fresh = _cgroup_measure()
    except (OSError, ValueError, IndexError, KeyError):
        try:
            fresh = _docker_stats()
        except Exception:
            return
    phones.clear()
    phones.update(fresh)


def server():
    disk = shutil.disk_usage(os.path.dirname(os.path.abspath(__file__)))
    result = {"disk_free": disk.free, "disk": disk.total}
    try:
        with open("/proc/stat") as f:
            ticks = [int(x) for x in f.readline().split()[1:9]]
        busy, total = sum(ticks) - ticks[3] - ticks[4], sum(ticks)
        if last and total > last["total"]:
            result["cpu"] = round(100 * (busy - last["busy"]) / (total - last["total"]))
        last.update(busy=busy, total=total)
        with open("/proc/meminfo") as f:
            memory = {k: int(v.split()[0]) * 1024 for k, v in (x.split(":") for x in f)}
        result.update(memory=memory["MemTotal"], memory_used=memory["MemTotal"] - memory["MemAvailable"])
    except OSError:
        pass   # not Linux: only in tests
    return result
