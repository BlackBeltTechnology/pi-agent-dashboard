"""Real backend: Qwen2.5-Omni **Thinker only** (Talker/token2wav tensors are never materialised), last-token pooling.

Deep tier (torch + transformers + pillow + pymupdf + ffmpeg). Imports are lazy so the quick tier never needs them.
NOT exercised by the quick-tier suite — verified only by the manual-only checks (test-plan P3, M1) on the real weights.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

from .. import template, weights
from ..config import DEFAULT_MODEL
from .base import Item

SAMPLE_RATE = 16_000
VIDEO_FPS = 2
DEFAULT_DPI = 150


class TransformersBackend:
    def __init__(self, model: str, hf_home: Path):
        self.model, self.hf_home = model, Path(hf_home)
        self.device = "cpu"
        self.dim: int | None = None
        self.loaded = False
        self._m = self._proc = self._tpl = None
        self._omni = self._is_omni()

    def _is_omni(self) -> bool:
        d = weights.model_dir(self.model, self.hf_home)
        if d is not None:
            return "thinker_config" in json.loads((d / "config.json").read_text())
        return self.model == DEFAULT_MODEL

    @property
    def modalities(self) -> frozenset:
        return frozenset({"text", "image", "audio", "video"}) if self._omni else frozenset({"text"})

    def load(self) -> None:
        import torch

        d = weights.require_local(self.model, self.hf_home)
        self.device = "mps" if torch.backends.mps.is_available() else "cpu"
        torch.set_default_dtype(torch.bfloat16)
        if self._omni:
            self._load_thinker(d, torch)
        else:
            from transformers import AutoModel, AutoTokenizer

            self._proc = AutoTokenizer.from_pretrained(d, padding_side="left")
            self._m = AutoModel.from_pretrained(d, dtype=torch.bfloat16).to(self.device).eval()
        try:
            self._m.to(self.device)
        except Exception:  # noqa: BLE001 — mps bf16 gaps: fall back to cpu
            self.device = "cpu"
            self._m.to("cpu")
        self.dim = int(self._m.config.get_text_config().hidden_size if hasattr(self._m.config, "get_text_config") else self._m.config.hidden_size)
        self.loaded = True

    def _load_thinker(self, d: Path, torch) -> None:
        from safetensors import safe_open
        from transformers import AutoConfig, Qwen2_5OmniProcessor, Qwen2_5OmniThinkerForConditionalGeneration

        index = json.loads((d / weights.INDEX_NAME).read_text())
        keys = weights.select_thinker_keys(index)
        model = Qwen2_5OmniThinkerForConditionalGeneration(AutoConfig.from_pretrained(d).thinker_config)
        expected, seen = set(model.state_dict()), set()
        for shard in sorted(weights.shards_for(index, keys)):
            sd = {}
            with safe_open(str(d / shard), framework="pt") as f:
                for k in keys:
                    if index["weight_map"][k] == shard:
                        sd[weights.strip_thinker_prefix(k)] = f.get_tensor(k).to(torch.bfloat16)
            res = model.load_state_dict(sd, strict=False)
            if res.unexpected_keys:
                raise RuntimeError(f"checkpoint tensors without a Thinker parameter: {res.unexpected_keys[:3]}")
            seen |= set(sd)
        if expected - seen:
            raise RuntimeError(f"Thinker parameters missing from the checkpoint: {sorted(expected - seen)[:3]}")
        if any(n.startswith(("talker", "token2wav")) for n, _ in model.named_parameters()):
            raise RuntimeError("speech-generation parameters were materialised")
        self._m = model.eval()
        self._proc = Qwen2_5OmniProcessor.from_pretrained(d)
        self._tpl = (d / "chat_template.jinja").read_text()

    # ------------------------------------------------------------------ embedding
    def embed(self, items: list[Item], kind: str, instruction: str | None) -> list[list[float]]:
        import torch

        out = []
        with torch.inference_mode():
            for it in items:
                out.append(self._embed_omni(it, kind, instruction, torch) if self._omni else self._embed_text(it, kind, instruction, torch))
        return out

    def _embed_text(self, it: Item, kind: str, instruction: str | None, torch) -> list[float]:
        text = f"Instruct: {instruction}\nQuery:{it.text}" if kind == "query" and instruction else it.text  # Qwen3-Embedding convention
        enc = self._proc([text], padding=True, return_tensors="pt").to(self.device)
        return self._m(**enc).last_hidden_state[0, -1].float().cpu().tolist()

    def _embed_omni(self, it: Item, kind: str, instruction: str | None, torch) -> list[float]:
        spec = {"text": it.text} if it.text is not None else {"modality": it.modality}
        prompt = template.render_input(self._tpl, kind, instruction, [spec])
        kw: dict = {}
        if it.modality in ("image", "pdf-page"):
            kw["images"] = [self._image(it)]
        elif it.modality == "audio":
            kw["audio"] = [self._audio(it)]
        elif it.modality == "video":
            kw["videos"] = [self._frames(it)]
        enc = self._proc(text=[prompt], return_tensors="pt", padding=True, **kw).to(self.device)
        hidden = self._m(**enc, output_hidden_states=True).hidden_states[-1]
        return hidden[0, -1].float().cpu().tolist()  # last non-padding token (batch of one: no padding)

    # ------------------------------------------------------------------ decode helpers
    def _image(self, it: Item):
        from PIL import Image

        if it.modality == "pdf-page":
            import fitz  # pymupdf

            with it.open() as f, fitz.open(stream=f.read(), filetype="pdf") as doc:
                pix = doc[(it.page or 1) - 1].get_pixmap(dpi=it.dpi or DEFAULT_DPI)
                return Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
        with it.open() as f:
            return Image.open(f).convert("RGB")

    def _ffmpeg(self, it: Item, *args: str) -> bytes:
        ff = shutil.which("ffmpeg")
        if not ff:
            raise RuntimeError("ffmpeg not found; run `pi-omni-embed doctor`")
        win = ["-ss", str(it.window[0]), "-t", str(it.window[1] - it.window[0])] if it.window else []
        r = subprocess.run([ff, "-v", "error", *win, "-i", it.path, *args], capture_output=True, timeout=600)
        if r.returncode:
            raise RuntimeError("ffmpeg could not decode the item")
        return r.stdout

    def _audio(self, it: Item):
        import numpy as np

        pcm = self._ffmpeg(it, "-f", "f32le", "-ac", "1", "-ar", str(SAMPLE_RATE), "pipe:1")
        return np.frombuffer(pcm, dtype=np.float32)

    def _frames(self, it: Item):
        import io
        import tempfile

        from PIL import Image

        with tempfile.TemporaryDirectory() as tmp:
            self._ffmpeg(it, "-vf", f"fps={VIDEO_FPS}", f"{tmp}/f%05d.png")
            return [Image.open(io.BytesIO(p.read_bytes())).convert("RGB") for p in sorted(Path(tmp).glob("f*.png"))]
