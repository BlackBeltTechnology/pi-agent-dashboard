"""Deterministic fake backend: hash-derived unit vectors, no model, counts calls. Used by tests and
``serve --backend fake`` (client/eval tests that need a real HTTP sidecar without weights)."""
from __future__ import annotations

import hashlib
import math
from pathlib import Path

from .. import weights
from .base import Item

ALL = frozenset({"text", "image", "audio", "video"})


class FakeBackend:
    device = "fake"

    def __init__(self, model: str = "fake/omni-embed", dim: int = 8, modalities=None,
                 require_weights: bool = False, hf_home: Path | None = None):
        self.model = model
        self.dim = dim
        self.modalities = frozenset(modalities) if modalities else ALL
        self.require_weights = require_weights
        self.hf_home = hf_home
        self.loaded = False
        self.load_calls = 0
        self.forward_calls = 0

    def load(self) -> None:
        self.load_calls += 1
        if self.require_weights:
            weights.require_local(self.model, self.hf_home)
        self.loaded = True

    def embed(self, items: list[Item], kind: str, instruction: str | None) -> list[list[float]]:
        self.forward_calls += 1
        return [self._vector(it) for it in items]

    def _vector(self, it: Item) -> list[float]:
        if it.text is not None:
            seed = b"text\0" + it.text.encode()
        else:
            with it.open() as f:
                head = f.read(64)  # never the whole file (sparse GiB fixtures)
            seed = f"{it.modality}\0{it.window}\0".encode() + head
        raw = hashlib.shake_256(seed).digest(self.dim * 2)
        v = [int.from_bytes(raw[i * 2:i * 2 + 2], "big") / 32767.5 - 1.0 for i in range(self.dim)]
        n = math.sqrt(sum(x * x for x in v)) or 1.0
        return [x / n for x in v]
