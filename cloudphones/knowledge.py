"""The knowledge section: structured project documents, history, and admin notes."""
import json
import re
import secrets
import time
from pathlib import Path

from proxies import UserError

DOCS = Path(__file__).resolve().parent / "knowledge"   # replaced by every update
NOTES = Path(__file__).resolve().parent / "notes"      # belongs to the user, updates never touch it

# Affects only ordering in the reader; unknown sections are kept at the end.
SECTION_ORDER = {
    "overview": 0, "guides": 10, "architecture": 20, "migration": 30,
    "history": 40, "experiments": 50, "decisions": 60, "reference": 70,
    "archive": 80, "index": 90,
}


def _unquote(value):
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
        return value[1:-1]
    return value


def split_frontmatter(text):
    """Return (metadata, body) for the tiny YAML subset used by the docs.

    Only scalar ``key: value`` lines are required here — no PyYAML dependency.
    Unknown keys are preserved for the reader.
    """
    if not text.startswith("---\n"):
        return {}, text
    end = text.find("\n---\n", 4)
    if end < 0:
        return {}, text
    meta = {}
    for line in text[4:end].splitlines():
        if not line.strip() or line.lstrip().startswith("#") or ":" not in line:
            continue
        key, value = line.split(":", 1)
        meta[key.strip()] = _unquote(value)
    return meta, text[end + 5:].lstrip("\n")


def article(path, section=None):
    text = path.read_text(encoding="utf-8")
    meta, body = split_frontmatter(text)
    title = meta.get("title") or (re.search(r"^# (.+)$", body, re.M) or [None, path.stem])[1]
    try:
        order = int(meta.get("order", 999))
    except (TypeError, ValueError):
        order = 999
    result = {
        "id": meta.get("id") or path.stem,
        "kind": section or meta.get("section") or path.parent.name,
        "section": meta.get("section") or section or path.parent.name,
        "status": meta.get("status") or "current",
        "title": title.strip(),
        "file": path.name,
        "path": path.relative_to(DOCS).as_posix(),
        "time": int(path.stat().st_mtime),
        "order": order,
        "text": text,
        "body": body,
    }
    for key in ("updated", "date", "summary"):
        if meta.get(key):
            result[key] = meta[key]
    return result


def listing():
    docs = [article(path) for path in DOCS.rglob("*.md") if path.is_file()]
    docs.sort(key=lambda a: (SECTION_ORDER.get(a["section"], 99), a["order"],
                              a.get("date") or a.get("updated") or "", a["title"]))
    notes = []
    for path in NOTES.glob("*.json"):
        note = json.loads(path.read_text(encoding="utf-8"))
        note.update({"section": "notes", "kind": "note", "status": "current",
                     "order": 999, "path": "", "file": "", "body": note.get("text", "")})
        notes.append(note)
    return docs + sorted(notes, key=lambda n: n["time"], reverse=True)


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
        NOTES.mkdir(mode=0o700, parents=True, exist_ok=True)
        path = NOTES / f"{key}.json"
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps({"id": key, "kind": "note", "title": title, "time": created, "text": text},
                               ensure_ascii=False), encoding="utf-8")
    temp.replace(path)
    return {"id": key}


def remove(key):
    note_file(key).unlink()
