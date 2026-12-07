"""Weight location, explicit ``pull``, and Thinker-only key selection (design D2).

Weights live under ``HF_HOME`` (default ``~/.pi/omni-embed/hf``) and are downloaded ONLY by ``pull``.
"""
from __future__ import annotations

from pathlib import Path

THINKER_PREFIX = "thinker."
INDEX_NAME = "model.safetensors.index.json"


class WeightsMissing(Exception):
    """The model is not present locally. Never triggers a download."""


def snapshot_download(*args, **kwargs):
    """Thin wrapper over ``huggingface_hub.snapshot_download`` (deep tier; imported lazily)."""
    from huggingface_hub import snapshot_download as _download

    return _download(*args, **kwargs)


def repo_dir(model: str, hf_home: Path) -> Path:
    return Path(hf_home) / "hub" / ("models--" + model.replace("/", "--"))


def model_dir(model: str, hf_home: Path) -> Path | None:
    """Newest snapshot dir holding the model files (the Ovis repo keeps them under ``model/``), else None."""
    snaps = repo_dir(model, hf_home) / "snapshots"
    if not snaps.is_dir():
        return None
    for snap in sorted(snaps.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
        for cand in (snap / "model", snap):
            if (cand / "config.json").is_file() and ((cand / INDEX_NAME).is_file() or any(cand.glob("*.safetensors"))):
                return cand
    return None


def require_local(model: str, hf_home: Path) -> Path:
    d = model_dir(model, hf_home)
    if d is None:
        raise WeightsMissing(f"model weights for {model} are not present under {hf_home}; "
                             "run `pi-omni-embed pull` to download them (embed never downloads)")
    return d


def pull(model: str, hf_home: Path) -> Path:
    """Download the model into ``<hf_home>/hub``. The only code path that touches the network."""
    Path(hf_home).mkdir(parents=True, exist_ok=True)
    snapshot_download(repo_id=model, cache_dir=str(Path(hf_home) / "hub"),
                      ignore_patterns=["figures/*", "Adaptor/*", "*.pdf", "*.png", "*.py"])
    return require_local(model, hf_home)


def select_thinker_keys(index: dict) -> list[str]:
    """Checkpoint tensor names to materialise: every ``thinker.`` key; Talker/token2wav are never loaded."""
    return [k for k in index["weight_map"] if k.startswith(THINKER_PREFIX)]


def strip_thinker_prefix(key: str) -> str:
    return key[len(THINKER_PREFIX):] if key.startswith(THINKER_PREFIX) else key


def shards_for(index: dict, keys: list[str]) -> set[str]:
    return {index["weight_map"][k] for k in keys}
