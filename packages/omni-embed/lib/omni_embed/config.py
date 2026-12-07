"""Effective sidecar configuration and its fingerprint (``configHash``)."""
from __future__ import annotations

import hashlib
import json
import os
from dataclasses import dataclass, field
from pathlib import Path

DEFAULT_MODEL = "ATH-MaaS/Ovis-Omni-Embedding-3B"


def default_data_dir() -> Path:
    """``$OMNI_EMBED_HOME`` or ``~/.pi/omni-embed`` (weights, validated.json, run/, eval/)."""
    env = os.environ.get("OMNI_EMBED_HOME")
    return Path(env) if env else Path.home() / ".pi" / "omni-embed"


@dataclass(frozen=True)
class Caps:
    """Per-item limits (defaults from design D3); 413 above."""

    file_bytes: int = 1 << 30
    audio_seconds: float = 600.0
    video_seconds: float = 300.0
    text_chars: int = 128_000


@dataclass(frozen=True)
class Config:
    model: str = DEFAULT_MODEL
    roots: tuple[str, ...] = ()  # allowlisted roots; stored as real paths
    caps: Caps = field(default_factory=Caps)
    data_dir: Path = field(default_factory=default_data_dir)
    state_dir: Path | None = None  # default: <data_dir>/run (or $OMNI_EMBED_STATE_DIR)
    hf_home: Path | None = None  # default: $HF_HOME or <data_dir>/hf
    idle_minutes: float = 15.0  # 0 = never shut down on idle

    def __post_init__(self) -> None:
        object.__setattr__(self, "roots", tuple(os.path.realpath(r) for r in self.roots))
        object.__setattr__(self, "data_dir", Path(self.data_dir))
        if self.state_dir is None:
            env = os.environ.get("OMNI_EMBED_STATE_DIR")
            object.__setattr__(self, "state_dir", Path(env) if env else self.data_dir / "run")
        if self.hf_home is None:
            env = os.environ.get("HF_HOME")
            object.__setattr__(self, "hf_home", Path(env) if env else self.data_dir / "hf")

    @property
    def validated_path(self) -> Path:
        return self.data_dir / "validated.json"

    def config_hash(self) -> str:
        """First 16 hex of sha256 over canonical JSON ``{caps, model, roots}`` (keys sorted, no spaces,
        whole-number floats written as ints, roots real-pathed + sorted). A client recomputes the same
        value to decide whether a live instance can be reused."""

        def num(x):
            return int(x) if isinstance(x, float) and x.is_integer() else x

        payload = {
            "model": self.model,
            "roots": sorted(self.roots),
            "caps": {"audioSeconds": num(self.caps.audio_seconds), "fileBytes": self.caps.file_bytes,
                     "textChars": self.caps.text_chars, "videoSeconds": num(self.caps.video_seconds)},
        }
        return hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()).hexdigest()[:16]
