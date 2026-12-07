"""``doctor``: report what the sidecar needs (uv, ffmpeg, weights, per-modality validation)."""
from __future__ import annotations

import shutil
import sys

from . import weights
from .config import Config
from .validation import ValidatedStore


def run(config: Config) -> int:
    rows: list[tuple[bool, str, str]] = []
    rows.append((sys.version_info >= (3, 11), "python", sys.version.split()[0]))
    uv = shutil.which("uv")
    rows.append((bool(uv), "uv", uv or "not found — install: https://docs.astral.sh/uv/getting-started/installation/"))
    for tool in ("ffmpeg", "ffprobe"):
        p = shutil.which(tool)
        rows.append((bool(p), tool, p or "not found — needed for audio/video (install ffmpeg)"))
    d = weights.model_dir(config.model, config.hf_home)
    rows.append((d is not None, "weights", str(d) if d else f"{config.model} absent under {config.hf_home} — run `pi-omni-embed pull`"))
    flags = ValidatedStore(config.validated_path).flags(config.model)
    rows.append((bool(flags) and all(flags.values()), "validation",
                 ", ".join(f"{m}={'ok' if v else 'FAILED'}" for m, v in sorted(flags.items())) or "none — run `pi-omni-embed validate`"))
    for ok, name, detail in rows:
        print(f"{'ok     ' if ok else 'MISSING'} {name:<11} {detail}")
    return 0 if all(ok for ok, _, _ in rows) else 1
