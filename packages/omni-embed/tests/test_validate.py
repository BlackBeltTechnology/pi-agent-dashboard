"""Per-modality validation gate persists across restarts (E16) and the suite-driven real checks."""
from __future__ import annotations

from conftest import MODEL

from omni_embed import validation
from omni_embed.backends.fake import FakeBackend


class ScriptedChecks:
    """Fake scorer: template always conforms; benchmark/smoke come from a table."""

    def __init__(self, table):
        self.table = table

    def template(self, modality):
        return True

    def benchmark(self, modality):
        return self.table[modality]["bench"]  # (measured, reported)

    def smoke(self, modality):
        return self.table[modality]["smoke"]


def test_e16_verdicts_survive_restart_and_are_reported_by_health(make_server, home, tmp_path):
    table = {"image": {"bench": (77.0, 77.55), "smoke": 0.95}, "audio": {"bench": (50.0, 50.08), "smoke": 0.85}}
    store = validation.ValidatedStore(home / "validated.json")
    result = validation.validate(MODEL, ["image", "audio"], ScriptedChecks(table), store)
    assert result["image"]["validated"] is True and result["audio"]["validated"] is False
    assert result["audio"]["checks"]["smoke"] == 0.85
    assert result["audio"]["checks"]["template"] is True

    client, srv, _be = make_server(validated={})
    assert client.health()[1]["validated"] == {"image": True, "audio": False}
    srv.stop()
    client2, _srv2, _be2 = make_server(validated={})  # restart: a fresh process reads validated.json again
    assert client2.health()[1]["validated"] == {"image": True, "audio": False}


def test_subtly_wrong_recipe_benchmark_miss_beyond_3_points_unvalidates(home):
    table = {"video": {"bench": (60.0, 64.99), "smoke": 0.99}}  # smoke passes, benchmark misses by ~5
    store = validation.ValidatedStore(home / "validated.json")
    result = validation.validate(MODEL, ["video"], ScriptedChecks(table), store)
    assert result["video"]["validated"] is False
    assert store.get(MODEL)["video"]["validated"] is False


def test_boundaries_exactly_3_points_and_exactly_90_percent_pass(home):
    table = {"image": {"bench": (74.55, 77.55), "smoke": 0.90}}
    result = validation.validate(MODEL, ["image"], ScriptedChecks(table), validation.ValidatedStore(home / "v.json"))
    assert result["image"]["validated"] is True


def test_suite_checks_score_hit_at_1_and_matched_over_mismatched_with_the_backend(tmp_path):
    be = FakeBackend(model=MODEL)
    be.load()
    suite = {"text": {
        "benchmark": {"queries": ["alpha", "beta"], "candidates": ["alpha", "beta", "gamma"], "gold": [0, 1],
                      "metric": "hit@1", "reported": 100.0},
        "pairs": [{"a": "alpha", "b": "alpha", "c": "gamma"}, {"a": "beta", "b": "beta", "c": "alpha"}],
    }}
    checks = validation.SuiteChecks(be, suite, template_ok=lambda modality: True)
    assert checks.benchmark("text") == (100.0, 100.0)
    assert checks.smoke("text") == 1.0
