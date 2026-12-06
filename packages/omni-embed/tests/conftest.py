"""Fixtures for the omni-embed pytest suite (quick tier only).

No torch, no transformers, no weights: the sidecar runs against ``FakeBackend`` and
every test uses temp dirs. ``make_server`` starts a real loopback ``SidecarServer``
on an ephemeral port; ``Client`` talks to it over HTTP with the published token.
"""
from __future__ import annotations

import json
import sys
import urllib.error
import urllib.request
import wave
from pathlib import Path

import pytest

PKG = Path(__file__).resolve().parents[1]
FIXTURES = Path(__file__).resolve().parent / "fixtures"
sys.path.insert(0, str(PKG / "lib"))

from omni_embed.backends.fake import FakeBackend  # noqa: E402
from omni_embed.config import Caps, Config  # noqa: E402
from omni_embed.server import SidecarServer  # noqa: E402
from omni_embed.validation import ValidatedStore  # noqa: E402

MODEL = "fake/omni-embed"
ALL_MODALITIES = {"text": True, "image": True, "audio": True, "video": True}


class Client:
    """Minimal HTTP client for a running ``SidecarServer``."""

    def __init__(self, srv: SidecarServer):
        self.srv = srv
        self.base = f"http://127.0.0.1:{srv.port}"

    def request(self, method: str, path: str, body=None, token="__default__"):
        tok = self.srv.token if token == "__default__" else token
        headers = {"Content-Type": "application/json"}
        if tok is not None:
            headers["Authorization"] = f"Bearer {tok}"
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(self.base + path, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.status, json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            raw = e.read()
            try:
                return e.code, json.loads(raw or b"{}")
            except ValueError:
                return e.code, {"raw": raw.decode(errors="replace")}

    def embed(self, items, kind="document", token="__default__", **extra):
        return self.request("POST", "/embed", {"kind": kind, "items": items, **extra}, token=token)

    def health(self, token="__default__"):
        return self.request("GET", "/health", token=token)


@pytest.fixture
def home(tmp_path, monkeypatch) -> Path:
    """Isolated ``OMNI_EMBED_HOME`` (state, validated.json, hf) — never the real one."""
    h = tmp_path / "omni-home"
    h.mkdir()
    monkeypatch.setenv("OMNI_EMBED_HOME", str(h))
    for var in ("HF_HOME", "HF_HUB_OFFLINE", "OMNI_EMBED_STATE_DIR"):
        monkeypatch.delenv(var, raising=False)
    return h


@pytest.fixture
def opens() -> list[str]:
    """Spy list: every media file the sidecar opens is appended here."""
    return []


@pytest.fixture
def make_server(home, opens, tmp_path):
    """Factory: start a fake-backed sidecar. Returns ``(Client, SidecarServer, FakeBackend)``."""
    started: list[SidecarServer] = []

    def factory(*, roots=(), caps: Caps | None = None, validated=ALL_MODALITIES, backend: FakeBackend | None = None,
                probe=None, idle_minutes: float = 0.0, state_dir: Path | None = None):
        cfg = Config(model=MODEL, roots=tuple(str(r) for r in roots), caps=caps or Caps(), data_dir=home,
                     state_dir=state_dir or home / "run", idle_minutes=idle_minutes)
        store = ValidatedStore(cfg.validated_path)
        for modality, ok in (validated or {}).items():
            store.set(MODEL, modality, ok, {"fixture": True})
        be = backend or FakeBackend(model=MODEL)

        def opener(path, mode="rb"):
            opens.append(str(path))
            return open(path, mode)

        kwargs = {"probe": probe} if probe else {}
        srv = SidecarServer(cfg, be, opener=opener, **kwargs)
        srv.start()
        started.append(srv)
        return Client(srv), srv, be

    yield factory
    for s in started:
        s.stop()


def write_wav(path: Path, seconds: float, rate: int = 1000) -> Path:
    """8-bit mono silent wav of ``seconds`` at a low rate (so 600.1 s stays tiny)."""
    frames = round(seconds * rate)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(1)
        w.setframerate(rate)
        w.writeframes(b"\x80" * frames)
    return path


@pytest.fixture
def model_index() -> dict:
    """The REAL ``model.safetensors.index.json`` of ATH-MaaS/Ovis-Omni-Embedding-3B (``model/``), vendored."""
    return json.loads((FIXTURES / "model.safetensors.index.json").read_text())
