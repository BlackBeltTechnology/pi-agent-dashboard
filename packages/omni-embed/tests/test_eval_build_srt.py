"""`eval build-srt` must never write into a repo checkout (E55) and builds a golden set elsewhere."""
from __future__ import annotations

import json
from pathlib import Path

from omni_embed import cli

SRT = """1
00:00:01,000 --> 00:00:05,000
The deployment pipeline promotes every build through staging first.

2
00:00:06,000 --> 00:00:09,500
<i>Short.</i>

3
00:00:10,000 --> 00:00:15,250
We rotate the signing keys quarterly and publish the fingerprints.
"""


def _snapshot(root: Path) -> list[str]:
    return sorted(str(p.relative_to(root)) for p in root.rglob("*"))


def _media(tmp: Path) -> Path:
    movies = tmp / "movies"
    movies.mkdir()
    (movies / "talk.srt").write_text(SRT)
    (movies / "talk.mp4").write_bytes(b"\x00\x00\x00\x18ftypmp42")
    return movies


def _set_home(monkeypatch, home: Path) -> None:
    home.mkdir(parents=True, exist_ok=True)
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("USERPROFILE", str(home))
    for var in ("OMNI_EMBED_HOME", "OMNI_EMBED_STATE_DIR", "HF_HOME"):
        monkeypatch.delenv(var, raising=False)


def test_e55_refuses_when_home_is_inside_a_repo_checkout_and_writes_nothing(tmp_path, monkeypatch, capsys):
    repo = tmp_path / "repo"
    (repo / ".git").mkdir(parents=True)
    movies = _media(tmp_path)
    _set_home(monkeypatch, repo / "home")
    before = _snapshot(repo)

    rc = cli.main(["eval", "build-srt", str(movies)])

    assert rc != 0
    assert "repo" in capsys.readouterr().err.lower()
    assert _snapshot(repo) == before  # no .pi/omni-embed/eval dir was even created


def test_build_srt_writes_a_golden_set_under_home_outside_any_repo(tmp_path, monkeypatch, capsys):
    movies = _media(tmp_path)
    home = tmp_path / "plain-home"
    _set_home(monkeypatch, home)

    rc = cli.main(["eval", "build-srt", str(movies), "--set", "talks"])

    assert rc == 0, capsys.readouterr().err
    out = home / ".pi" / "omni-embed" / "eval" / "talks.golden.json"
    items = json.loads(out.read_text())
    assert [i["q"] for i in items] == [
        "The deployment pipeline promotes every build through staging first.",
        "We rotate the signing keys quarterly and publish the fingerprints.",
    ]  # the 1-word cue is dropped; markup is stripped
    assert all(i["expect"].endswith("talk.mp4") for i in items)
    assert (items[0]["start"], items[0]["end"]) == (1.0, 5.0)
