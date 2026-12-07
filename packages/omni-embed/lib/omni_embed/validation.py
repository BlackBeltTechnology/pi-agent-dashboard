"""Per-modality encoding-correctness gate (design D2) and its persisted verdicts.

A modality is validated only when (a) the model's rendered template equals the pinned golden, (b) one
benchmark task reproduces the publisher score within ±3 points, and (c) matched-pair cosine beats
mismatched-pair cosine for ≥90% of pairs. Verdicts live in ``<data_dir>/validated.json``.
"""
from __future__ import annotations

import json
import math
import os
import time
from pathlib import Path
from typing import Callable, Protocol

BENCH_TOLERANCE = 3.0
SMOKE_MIN = 0.90


class Checks(Protocol):
    def template(self, modality: str) -> bool: ...
    def benchmark(self, modality: str) -> tuple[float, float]: ...  # (measured, publisher-reported)
    def smoke(self, modality: str) -> float: ...  # fraction of pairs with matched > mismatched cosine


class ValidatedStore:
    """``{model: {modality: {validated, checks, at}}}``; unreadable file = nothing validated (fail closed)."""

    def __init__(self, path: Path):
        self.path = Path(path)

    def _read(self) -> dict:
        try:
            data = json.loads(self.path.read_text())
            return data if isinstance(data, dict) else {}
        except (OSError, ValueError):
            return {}

    def get(self, model: str) -> dict:
        m = self._read().get(model)
        return m if isinstance(m, dict) else {}

    def flags(self, model: str) -> dict[str, bool]:
        return {mod: bool(v.get("validated")) for mod, v in self.get(model).items() if isinstance(v, dict)}

    def set(self, model: str, modality: str, ok: bool, checks: dict) -> None:
        data = self._read()
        data.setdefault(model, {})[modality] = {"validated": bool(ok), "checks": checks,
                                                "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(f".{os.getpid()}.tmp")
        tmp.write_text(json.dumps(data, indent=2))
        os.replace(tmp, self.path)


def validate(model: str, modalities: list[str], checks: Checks, store: ValidatedStore) -> dict:
    result = {}
    for m in modalities:
        template_ok = bool(checks.template(m))
        measured, reported = checks.benchmark(m)
        smoke = checks.smoke(m)
        delta = round(abs(measured - reported), 6)
        record = {"template": template_ok,
                  "benchmark": {"measured": measured, "reported": reported, "delta": delta, "ok": delta <= BENCH_TOLERANCE},
                  "smoke": smoke}
        ok = template_ok and record["benchmark"]["ok"] and smoke >= SMOKE_MIN
        store.set(model, m, ok, record)
        result[m] = {"validated": ok, "checks": record}
    return result


def _cos(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b)) / ((math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))) or 1.0)


class SuiteChecks:
    """Benchmark + smoke driven by a user-supplied suite file (public-task data is not bundled):

    ``{modality: {"benchmark": {"queries": [...], "candidates": [...], "gold": [idx, ...], "reported": 77.5},
                  "pairs": [{"a": X, "b": X', "c": mismatched}, ...]}}`` where an item is a text string or
    ``{"modality", "path", "window"?}``. The benchmark metric is Hit@1 (×100).
    """

    def __init__(self, backend, suite: dict, template_ok: Callable[[str], bool]):
        self.backend, self.suite, self._template_ok = backend, suite, template_ok

    def _embed(self, raw: list, kind: str) -> list[list[float]]:
        from .backends.base import Item

        items = [Item(modality="text", text=r) if isinstance(r, str) else
                 Item(modality=r["modality"], path=r["path"], window=tuple(r["window"]) if r.get("window") else None)
                 for r in raw]
        return self.backend.embed(items, kind, None)

    def template(self, modality: str) -> bool:
        return self._template_ok(modality)

    def benchmark(self, modality: str) -> tuple[float, float]:
        b = self.suite[modality]["benchmark"]
        q, c = self._embed(b["queries"], "query"), self._embed(b["candidates"], "document")
        hits = sum(1 for i, qv in enumerate(q) if max(range(len(c)), key=lambda j: _cos(qv, c[j])) == b["gold"][i])
        return 100.0 * hits / len(q), float(b["reported"])

    def smoke(self, modality: str) -> float:
        pairs = self.suite[modality]["pairs"]
        a, b, c = (self._embed([p[k] for p in pairs], "document") for k in ("a", "b", "c"))
        return sum(1 for i in range(len(pairs)) if _cos(a[i], b[i]) > _cos(a[i], c[i])) / len(pairs)
