"""Render the model input through the model's own ``chat_template.jinja`` (design D2, validation step a)."""
from __future__ import annotations

import json
from pathlib import Path

from jinja2.sandbox import ImmutableSandboxedEnvironment

GOLDEN_PATH = Path(__file__).parent / "data" / "template_golden.json"
_TAG = {"image": "image", "pdf-page": "image", "audio": "audio", "video": "video"}


def render_input(template: str, kind: str, instruction: str | None, items: list[dict]) -> str:
    """Rendered prompt string for one embed input (same Jinja flags as transformers' ``apply_chat_template``).

    ``items``: ``{"text": ...}`` or ``{"modality": image|pdf-page|audio|video}``. The task instruction applies
    to queries only, as its own leading line; a PDF page is rasterised, so it renders as an image.
    """
    content: list[dict] = []
    if kind == "query" and instruction:
        content.append({"type": "text", "text": instruction + "\n"})
    for it in items:
        if "text" in it:
            content.append({"type": "text", "text": it["text"]})
        else:
            content.append({"type": _TAG[it["modality"]]})
    env = ImmutableSandboxedEnvironment(trim_blocks=True, lstrip_blocks=True)
    return env.from_string(template).render(messages=[{"role": "user", "content": content}], add_generation_prompt=False)


def conforms(template: str) -> bool:
    """Validation step (a): the model's template renders every pinned case byte-for-byte as the golden."""
    cases = json.loads(GOLDEN_PATH.read_text())["cases"]
    return all(render_input(template, c["kind"], c["instruction"], c["items"]) == c["rendered"] for c in cases)
