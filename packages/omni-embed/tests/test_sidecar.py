"""Sidecar HTTP contract: auth, state file, scoping, caps, modality + validation gates, health, weights
(test-plan E1-E13). Fake backend, loopback, temp dirs only."""
from __future__ import annotations

import math
import os
import time
from pathlib import Path

from conftest import MODEL, write_wav

from omni_embed import weights
from omni_embed.backends.fake import FakeBackend
from omni_embed.config import Caps

ONE_GIB = 1 << 30


def _png(p: Path, payload: bytes = b"\x89PNG\r\n\x1a\nfake") -> Path:
    p.write_bytes(payload)
    return p


# ------------------------------------------------------------------ E1 / E2: local-only

def test_e1_missing_or_wrong_token_is_401_and_never_runs_the_model(make_server):
    client, _srv, be = make_server()
    assert client.embed([{"text": "a"}], token=None)[0] == 401
    assert client.embed([{"text": "a"}], token="wrong-token")[0] == 401
    assert client.health(token="wrong-token")[0] == 401
    assert be.forward_calls == 0
    assert be.load_calls == 0


def test_e2_state_file_is_user_only_and_socket_is_loopback(make_server, home):
    _client, srv, _be = make_server()
    state = home / "run" / "sidecar.json"
    assert state.stat().st_mode & 0o777 == 0o600
    assert (home / "run").stat().st_mode & 0o777 == 0o700
    info = __import__("json").loads(state.read_text())
    assert info["port"] == srv.port and info["token"] == srv.token
    assert info["pid"] == os.getpid() and info["model"] == MODEL and info["configHash"]
    assert srv.httpd.server_address[0] == "127.0.0.1"
    assert srv.httpd.socket.getsockname()[0] == "127.0.0.1"


# ------------------------------------------------------------------ E3: allowlist

def test_e3_allowlist_rejects_dotdot_and_symlink_escapes_without_opening(make_server, tmp_path, opens):
    a, b = tmp_path / "a", tmp_path / "b"
    a.mkdir()
    b.mkdir()
    _png(a / "x.png")
    _png(b / "y.png")
    _png(b / "z.png")
    (a / "link.png").symlink_to(b / "z.png")
    client, _srv, _be = make_server(roots=[a])

    assert client.embed([{"path": f"{a}/../b/y.png", "modality": "image"}])[0] == 403
    assert client.embed([{"path": str(a / "link.png"), "modality": "image"}])[0] == 403
    assert opens == []  # the file was never read for either reject

    status, body = client.embed([{"path": str(a / "x.png"), "modality": "image"}])
    assert status == 200, body
    assert len(opens) == 1 and opens[0].endswith("x.png")


# ------------------------------------------------------------------ E4-E7: caps (BVA)

def test_e4_audio_cap_600s_with_and_without_window(make_server, tmp_path):
    write_wav(tmp_path / "w600.wav", 600.0)
    write_wav(tmp_path / "w6001.wav", 600.1)
    write_wav(tmp_path / "w601.wav", 601.0)
    client, _srv, _be = make_server(roots=[tmp_path])
    assert client.embed([{"path": str(tmp_path / "w600.wav"), "modality": "audio"}])[0] == 200
    assert client.embed([{"path": str(tmp_path / "w6001.wav"), "modality": "audio"}])[0] == 413
    windowed = {"path": str(tmp_path / "w601.wav"), "modality": "audio", "window": {"start": 0, "end": 30}}
    assert client.embed([windowed])[0] == 200


def test_e5_video_cap_300s_from_metadata(make_server, tmp_path):
    for n in ("v300.mp4", "v3001.mp4"):
        (tmp_path / n).write_bytes(b"\x00\x00\x00\x18ftypmp42")
    durations = {"v300.mp4": 300.0, "v3001.mp4": 300.1}
    client, _srv, _be = make_server(roots=[tmp_path], probe=lambda path, modality: durations[os.path.basename(path)])
    assert client.embed([{"path": str(tmp_path / "v300.mp4"), "modality": "video"}])[0] == 200
    assert client.embed([{"path": str(tmp_path / "v3001.mp4"), "modality": "video"}])[0] == 413


def test_e6_text_cap_128000_chars(make_server):
    client, _srv, _be = make_server()
    assert client.embed([{"text": "a" * 128_000}])[0] == 200
    assert client.embed([{"text": "a" * 128_001}])[0] == 413


def test_e7_file_size_cap_1gib_is_checked_by_stat_before_opening(make_server, tmp_path, opens):
    for name, size in (("at.png", ONE_GIB), ("over.png", ONE_GIB + 1)):
        with open(tmp_path / name, "wb") as f:
            f.truncate(size)  # sparse
    client, _srv, _be = make_server(roots=[tmp_path])

    over = client.embed([{"path": str(tmp_path / "over.png"), "modality": "image"}])
    assert over[0] == 413
    assert opens == []  # rejected on stat alone

    at = client.embed([{"path": str(tmp_path / "at.png"), "modality": "image"}])
    assert at[0] == 200, at  # the size check passes (a later decode failure would not be a 413)


# ------------------------------------------------------------------ E8-E11: contract + gates

def test_e8_unknown_modality_names_the_item_and_embeds_nothing(make_server):
    client, _srv, be = make_server()
    status, body = client.embed([{"text": "ok"}, {"modality": "hologram", "path": "/nope"}])
    assert status == 400
    assert body["index"] == 1 and "item 1" in body["error"]
    assert be.forward_calls == 0


def test_e9_text_only_model_rejects_image(make_server, tmp_path):
    _png(tmp_path / "x.png")
    client, _srv, be = make_server(roots=[tmp_path], backend=FakeBackend(model=MODEL, modalities={"text"}))
    status, body = client.embed([{"path": str(tmp_path / "x.png"), "modality": "image"}])
    assert status == 400
    assert "unsupported by loaded model" in body["error"]
    assert be.forward_calls == 0
    assert client.embed([{"text": "still fine"}])[0] == 200


def test_e10_unvalidated_modality_is_400_naming_the_missing_validation(make_server, tmp_path):
    _png(tmp_path / "x.png")
    (tmp_path / "c.mp4").write_bytes(b"\x00\x00\x00\x18ftypmp42")
    client, _srv, be = make_server(roots=[tmp_path], validated={"text": True, "image": True, "video": False},
                                   probe=lambda p, m: 5.0)
    status, body = client.embed([{"path": str(tmp_path / "c.mp4"), "modality": "video"}])
    assert status == 400
    assert "video" in body["error"] and "validat" in body["error"]
    assert be.forward_calls == 0
    assert client.embed([{"path": str(tmp_path / "x.png"), "modality": "image"}])[0] == 200


def test_e11_mixed_batch_returns_ordered_unit_vectors_of_reported_dim(make_server, tmp_path):
    _png(tmp_path / "x.png", b"\x89PNG\r\n\x1a\nimage-bytes")
    client, _srv, _be = make_server(roots=[tmp_path])
    img = {"path": str(tmp_path / "x.png"), "modality": "image"}

    status, body = client.embed([{"text": "a"}, img])
    assert status == 200, body
    assert body["model"] == MODEL and len(body["vectors"]) == 2
    for v in body["vectors"]:
        assert len(v) == body["dim"]
        assert abs(math.sqrt(sum(x * x for x in v)) - 1.0) < 1e-3
    # input order: each position equals the same item embedded alone
    assert client.embed([{"text": "a"}])[1]["vectors"][0] == body["vectors"][0]
    assert client.embed([img])[1]["vectors"][0] == body["vectors"][1]
    assert body["vectors"][0] != body["vectors"][1]


# ------------------------------------------------------------------ E12 / E13: health + weights

def test_e12_health_before_first_embed_does_not_load_the_model(make_server):
    client, srv, be = make_server(validated={"text": True, "image": False})
    status, body = client.health()
    assert status == 200
    assert body["ok"] is True and body["loaded"] is False and body["model"] == MODEL
    assert body["validated"] == {"text": True, "image": False}
    assert body["configHash"] == srv.config.config_hash() and "device" in body
    assert be.load_calls == 0


def test_e13_absent_weights_name_the_pull_command_and_never_download(make_server, home, monkeypatch):
    hf = home / "empty-hf"
    hf.mkdir()
    calls = []
    monkeypatch.setattr(weights, "snapshot_download", lambda *a, **k: calls.append((a, k)))
    monkeypatch.setenv("HF_HOME", str(hf))
    client, _srv, be = make_server(backend=FakeBackend(model=MODEL, require_weights=True, hf_home=hf))
    status, body = client.embed([{"text": "hello"}])
    assert status == 503
    assert "pi-omni-embed pull" in body["error"]
    assert calls == []
    assert be.forward_calls == 0


# ------------------------------------------------------------------ not in the plan: idle shutdown (D3)

def test_idle_period_shuts_the_instance_down_and_removes_the_state_file(make_server, home):
    client, srv, _be = make_server(idle_minutes=0.01)  # 0.6 s
    assert client.health()[0] == 200
    deadline = time.time() + 10
    while time.time() < deadline and not srv.stopped:
        time.sleep(0.05)
    assert srv.stopped
    assert not (home / "run" / "sidecar.json").exists()


def test_caps_are_part_of_the_config_hash(home):
    from omni_embed.config import Config

    base = Config(model=MODEL, roots=("/r",), data_dir=home)
    assert base.config_hash() == Config(model=MODEL, roots=("/r",), data_dir=home).config_hash()
    assert base.config_hash() != Config(model=MODEL, roots=("/r", "/s"), data_dir=home).config_hash()
    assert base.config_hash() != Config(model=MODEL, roots=("/r",), caps=Caps(audio_seconds=1), data_dir=home).config_hash()
    assert base.config_hash() != Config(model="other", roots=("/r",), data_dir=home).config_hash()
