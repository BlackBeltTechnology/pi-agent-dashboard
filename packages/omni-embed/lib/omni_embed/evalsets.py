"""``eval build-srt``: local SRT files -> text->audio golden set, written ONLY outside any git checkout
(private data must never reach the repo; design D8, spec: private golden sets)."""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

MEDIA_EXT = (".mp4", ".mov", ".mkv", ".webm", ".m4v", ".mp3", ".m4a", ".wav", ".flac", ".ogg")
_TIME = re.compile(r"(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)")
_MARKUP = re.compile(r"<[^>]+>|\{\\[^}]*\}")


class RefusedPath(Exception):
    pass


def inside_git_checkout(path: Path) -> Path | None:
    """The checkout root containing ``path`` (nearest ancestor with a ``.git``), else None."""
    p = Path(os.path.realpath(path))
    for cand in (p, *p.parents):
        if (cand / ".git").exists():
            return cand
    return None


def _secs(h, m, s, ms) -> float:
    return int(h) * 3600 + int(m) * 60 + int(s) + int(ms.ljust(3, "0")[:3]) / 1000


def parse_srt(text: str) -> list[tuple[float, float, str]]:
    cues = []
    for block in re.split(r"\r?\n\s*\r?\n", text.strip()):
        lines = block.splitlines()
        for n, line in enumerate(lines):
            m = _TIME.search(line)
            if m:
                g = m.groups()
                body = " ".join(_MARKUP.sub("", ln).strip() for ln in lines[n + 1:]).strip()
                cues.append((_secs(*g[:4]), _secs(*g[4:]), re.sub(r"\s+", " ", body)))
                break
    return cues


def sibling_media(srt: Path) -> Path | None:
    for ext in MEDIA_EXT:
        cand = srt.with_suffix(ext)
        if cand.is_file():
            return cand
    return None


def build(src: Path, out_dir: Path, set_name: str, *, min_words: int = 6, max_items: int = 200) -> tuple[Path, dict]:
    """Write ``<out_dir>/<set_name>.golden.json`` = ``[{q, expect, start, end}]``. Returns (file, counts)."""
    root = inside_git_checkout(out_dir)
    if root is not None:
        raise RefusedPath(f"refusing to write private eval sets inside the repository checkout {root}; "
                          "point HOME or OMNI_EMBED_HOME outside any git repo")
    items, skipped = [], 0
    for srt in sorted(src.rglob("*.srt")):
        media = sibling_media(srt)
        if media is None:
            skipped += 1
            continue
        for start, end, body in parse_srt(srt.read_text(errors="replace")):
            if len(body.split()) >= min_words:
                items.append({"q": body, "expect": str(media), "start": start, "end": end})
    if len(items) > max_items:
        step = len(items) / max_items
        items = [items[int(i * step)] for i in range(max_items)]
    out_dir.mkdir(parents=True, exist_ok=True)
    os.chmod(out_dir, 0o700)
    out = out_dir / f"{set_name}.golden.json"
    out.write_text(json.dumps(items, indent=2, ensure_ascii=False))
    os.chmod(out, 0o600)
    return out, {"items": len(items), "srtWithoutMedia": skipped}
