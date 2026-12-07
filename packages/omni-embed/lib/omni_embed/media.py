"""Media metadata probes (duration) — no decoding."""
from __future__ import annotations

import shutil
import subprocess
import wave


class MediaError(Exception):
    """Media could not be probed or decoded."""


def probe_duration(path: str, modality: str) -> float:
    """Seconds of an audio/video file: ``.wav`` header via stdlib, anything else via ``ffprobe``."""
    if modality == "audio" and path.lower().endswith(".wav"):
        try:
            with wave.open(path, "rb") as w:
                return w.getnframes() / float(w.getframerate())
        except (wave.Error, EOFError, ZeroDivisionError) as e:
            raise MediaError(f"unreadable wav header: {e}") from e
    ffprobe = shutil.which("ffprobe")
    if not ffprobe:
        raise MediaError("ffprobe not found; run `pi-omni-embed doctor`")
    r = subprocess.run([ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", path],
                       capture_output=True, text=True, timeout=60)
    try:
        return float(r.stdout.strip())
    except ValueError as e:
        raise MediaError("ffprobe could not read a duration") from e
