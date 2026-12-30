"""Offline checks for the knowledge-base structure."""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
sys.path.insert(0, str(ROOT / "cloudphones"))
import knowledge  # noqa: E402

SECTIONS = {"overview", "guides", "architecture", "migration", "history",
            "experiments", "decisions", "reference", "archive", "index"}
STATUSES = {"current", "partial", "historical", "archived"}


def main():
    errors = []
    ids = set()
    knowledge.DOCS = DOCS
    for path in sorted(DOCS.rglob("*.md")):
        text = path.read_text(encoding="utf-8")
        meta, body = knowledge.split_frontmatter(text)
        rel = path.relative_to(ROOT)
        for key in ("id", "section", "status", "updated", "order"):
            if not meta.get(key):
                errors.append(f"{rel}: no frontmatter {key}")
        if meta.get("id") in ids:
            errors.append(f"{rel}: duplicate id {meta.get('id')}")
        ids.add(meta.get("id"))
        if meta.get("section") not in SECTIONS:
            errors.append(f"{rel}: unknown section {meta.get('section')}")
        if meta.get("status") not in STATUSES:
            errors.append(f"{rel}: unknown status {meta.get('status')}")
        if not re.search(r"^# .+", body, re.M):
            errors.append(f"{rel}: no H1")
        for match in re.finditer(r"\]\(([^)]+)\)", text):
            url = match.group(1).strip()
            if url.startswith(("http:", "https:", "mailto:", "#")):
                continue
            target = (path.parent / url.split("#")[0]).resolve()
            if not target.exists():
                errors.append(f"{rel}: broken link {url}")
    if not (DOCS / "README.md").exists():
        errors.append("docs/README.md missing")
    if not (DOCS / "00-now.md").exists():
        errors.append("docs/00-now.md missing")
    if errors:
        print("\n".join(errors))
        raise SystemExit(1)
    print(f"DOCS OK: {len(ids)} files, {len(list(DOCS.rglob('*.md')))} markdown files")


if __name__ == "__main__":
    main()
