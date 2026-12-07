"""Backend protocol + the resolved batch item handed to a backend."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Protocol


@dataclass
class Item:
    """One validated batch item. Files are reached only through ``open()`` (the server's opener)."""

    modality: str  # text | image | pdf-page | audio | video
    text: str | None = None
    path: str | None = None  # real path, already allowlist-checked
    window: tuple[float, float] | None = None  # seconds
    page: int | None = None  # pdf-page, 1-based
    dpi: int | None = None
    opener: Callable = open

    def open(self):
        return self.opener(self.path, "rb")


class Backend(Protocol):
    model: str
    device: str
    dim: int | None
    modalities: frozenset  # what the loaded model can embed: subset of text/image/audio/video
    loaded: bool

    def load(self) -> None: ...

    def embed(self, items: list[Item], kind: str, instruction: str | None) -> list[list[float]]: ...
