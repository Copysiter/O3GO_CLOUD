"""How busy the server and every phone are."""
import os
import shutil

from proxies import run

phones, last = {}, {}


def measure():
    out = run(["docker", "stats", "--no-stream", "--format", "{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}"]).decode()
    fresh = {}
    for row in out.splitlines():
        name, cpu, memory = row.split("\t")
        if name.startswith("cp-") and cpu.endswith("%"):
            fresh[name[3:]] = {"cpu": round(float(cpu[:-1])), "memory": memory.split(" / ")[0]}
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
