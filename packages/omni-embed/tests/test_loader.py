"""Thinker-only key selection (E14) and chat-template rendering (E15), on vendored real fixtures."""
from __future__ import annotations

import json
from pathlib import Path

import pytest
from conftest import FIXTURES

from omni_embed import template, weights

DATA = Path(__file__).resolve().parents[1] / "lib" / "omni_embed" / "data"


def test_e14_loader_selects_only_thinker_keys_from_the_real_index(model_index):
    weight_map = model_index["weight_map"]
    # the fixture really is the full Qwen2.5-Omni checkpoint (otherwise this test proves nothing)
    assert any(k.startswith("talker.") for k in weight_map)
    assert any(k.startswith("token2wav.") for k in weight_map)
    expected = sum(1 for k in weight_map if k.startswith("thinker."))
    assert expected > 1000

    keys = weights.select_thinker_keys(model_index)
    assert keys and all(k.startswith("thinker.") for k in keys)
    assert not [k for k in keys if k.startswith(("talker.", "token2wav."))]
    assert len(keys) == expected == len(set(keys))

    shards = weights.shards_for(model_index, keys)
    assert shards and shards <= set(weight_map.values())


def test_e14_stripped_names_match_the_thinker_module_layout(model_index):
    stripped = [weights.strip_thinker_prefix(k) for k in weights.select_thinker_keys(model_index)]
    assert all(not s.startswith("thinker.") for s in stripped)
    assert "model.embed_tokens.weight" in stripped and "visual.patch_embed.proj.weight" in stripped


TEMPLATE = (FIXTURES / "chat_template.jinja").read_text()
GOLDEN = json.loads((DATA / "template_golden.json").read_text())


def test_e15_rendered_input_equals_the_pinned_golden_byte_for_byte():
    assert {c["id"] for c in GOLDEN["cases"]} >= {"text-query", "text-document", "image-document", "audio-document"}
    for case in GOLDEN["cases"]:
        rendered = template.render_input(TEMPLATE, case["kind"], case["instruction"], case["items"])
        assert rendered == case["rendered"], case["id"]


def test_e15_text_query_literal_is_hand_pinned():
    rendered = template.render_input(TEMPLATE, "query", "Retrieve relevant documentation.",
                                     [{"text": "How do I restart the dashboard server?"}])
    assert rendered == (
        "<|im_start|>system\nYou are a helpful assistant.<|im_end|>\n"
        "<|im_start|>user\nRetrieve relevant documentation.\nHow do I restart the dashboard server?<|im_end|>\n"
    )


def test_e15_media_placeholders_come_from_the_template():
    img = template.render_input(TEMPLATE, "document", None, [{"modality": "image"}])
    aud = template.render_input(TEMPLATE, "document", None, [{"modality": "audio"}])
    vid = template.render_input(TEMPLATE, "document", None, [{"modality": "video"}])
    assert "<|vision_bos|><|IMAGE|><|vision_eos|>" in img
    assert "<|audio_bos|><|AUDIO|><|audio_eos|>" in aud
    assert "<|vision_bos|><|VIDEO|><|vision_eos|>" in vid
    pdf = template.render_input(TEMPLATE, "document", None, [{"modality": "pdf-page"}])
    assert pdf == img  # a PDF page is rasterised and encoded as an image
