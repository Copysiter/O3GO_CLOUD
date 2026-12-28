"""The knowledge section: project documents, the work diary, and notes written in the panel."""
import json
import re
import secrets
import time
from pathlib import Path

from proxies import UserError

DOCS = Path(__file__).resolve().parent / "knowledge"   # replaced by every update
NOTES = Path(__file__).resolve().parent / "notes"      # belongs to the user, updates never touch it


def article(path, kind):
    text = path.read_text(encoding="utf-8")
    title = re.search(r"^# (.+)$", text, re.M)
    return {"id": f"{kind}-{path.stem}", "kind": kind, "title": title[1].strip() if title else path.stem,
            "file": path.name, "time": int(path.stat().st_mtime), "text": text}


def listing():
    diary = sorted((DOCS / "diary").glob("*.md"), reverse=True)
    docs = sorted(DOCS.glob("*.md"), key=lambda p: (p.name != "README.md", p.name))
    notes = [json.loads(p.read_text(encoding="utf-8")) for p in NOTES.glob("*.json")]
    return ([article(p, "diary") for p in diary] + sorted(notes, key=lambda n: n["time"], reverse=True)
            + [article(p, "doc") for p in docs])


def note_file(key):
    path = NOTES / f"{key}.json"
    if not re.fullmatch(r"[0-9a-f]{8}", key) or not path.exists():
        raise UserError("Такой записи нет")
    return path


def save(key, title, text):
    title, text = title.strip(), text.replace("\r\n", "\n").strip()
    if not title or len(title) > 120 or not title.isprintable():
        raise UserError("Заголовок: одна строка до 120 символов")
    if not text or len(text) > 50000:
        raise UserError("Текст: от 1 до 50 000 символов")
    if key:
        path = note_file(key)
        created = json.loads(path.read_text(encoding="utf-8"))["time"]
    else:
        key, created = secrets.token_hex(4), int(time.time())
        NOTES.mkdir(mode=0o700, exist_ok=True)
        path = NOTES / f"{key}.json"
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps({"id": key, "kind": "note", "title": title, "time": created, "text": text},
                               ensure_ascii=False), encoding="utf-8")
    temp.replace(path)
    return {"id": key}


def remove(key):
    note_file(key).unlink()
