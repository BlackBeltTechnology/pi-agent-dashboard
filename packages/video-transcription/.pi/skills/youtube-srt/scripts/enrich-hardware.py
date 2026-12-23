#!/usr/bin/env python3
"""PROTOTYPE — enrich docs/models catalog with hardware fit, speed and rent price.

Sources (public, no API key):
  * HF localai4/localai-hardware-dataset (CC-BY-4.0): models, gpus, compatibility
    (fit verdict + *estimated* tok/s), measured_benchmarks (llama.cpp, measured tok/s).
  * skypilot-org/skypilot-catalog v8 vms.csv: on-demand $/h for vast, runpod, lambda.

Usage: enrich-hardware.py <models.jsonl> <out-dir> [--aliases aliases.json]
Writes <out-dir>/hardware-perf.jsonl and <out-dir>/hardware-perf.md.
HTTP goes through curl (python's bundled certs fail on some macOS installs).
"""
import csv, io, json, math, re, subprocess, sys, time, urllib.parse
from collections import defaultdict
from pathlib import Path

DS = "localai4/localai-hardware-dataset"
HF = "https://datasets-server.huggingface.co"
SKY = "https://raw.githubusercontent.com/skypilot-org/skypilot-catalog/master/catalogs/v8/{}/vms.csv"
CLOUDS = ["vast", "runpod", "lambda"]

# localai gpu slug -> skypilot AcceleratorName(s). Only GPUs you can rent.
RENT = {
    "rtx-3060-12gb": ["RTX3060"], "rtx-3090": ["RTX3090"], "rtx-4060": ["RTX4060"],
    "rtx-4070": ["RTX4070"], "rtx-4090": ["RTX4090"], "rtx-5070": ["RTX5070"], "rtx-5090": ["RTX5090"],
    "nvidia-a4000": ["RTXA4000"], "nvidia-a5000": ["RTXA5000"], "nvidia-a6000": ["RTXA6000", "A6000"],
    "nvidia-rtx-6000-ada": ["RTX6000-Ada"], "nvidia-l4": ["L4"], "nvidia-l40": ["L40"], "nvidia-l40s": ["L40S"],
    "nvidia-a100-40gb-pcie": ["A100"], "nvidia-a100-80gb-sxm4": ["A100-80GB-SXM", "A100-80GB"],
    "nvidia-h100-pcie-80gb": ["H100"], "nvidia-h100-sxm5-80gb": ["H100-SXM", "H100"],
    "nvidia-h200-sxm-141gb": ["H200-SXM", "H200"], "amd-instinct-mi300x": ["MI300X"],
    "nvidia-rtx-pro-6000-blackwell": ["RTXPRO6000", "RTXPRO6000WS"],
}
# Datacenter cards for multi-GPU sizing when nothing fits on one card: (accel, VRAM GB).
MULTI = [("H100-SXM", 80), ("H200-SXM", 141), ("MI300X", 192), ("B200", 180)]
# Suffix allowed after our model name inside an upstream name (size/variant noise, not forks).
SUFFIX_OK = re.compile(r"^(\d+b)?(a\d+b)?(it|instruct|reasoning|bf16|fp8)*$")


def curl(url, tries=5):
    for i in range(tries):
        p = subprocess.run(["curl", "-sfL", "--max-time", "60", url], capture_output=True, text=True)
        if p.returncode == 0:
            return p.stdout
        time.sleep(2 ** i)  # HF datasets-server drops connections under bursts (curl exit 56)
    raise RuntimeError(f"curl failed ({p.returncode}) after {tries} tries: {url}")


def hf_rows(config, where=None):
    out, off = [], 0
    while True:
        q = {"dataset": DS, "config": config, "split": "train", "offset": off, "length": 100}
        if where:
            q["where"] = where
        j = json.loads(curl(f"{HF}/{'filter' if where else 'rows'}?{urllib.parse.urlencode(q)}"))
        out += [r["row"] for r in j["rows"]]
        off += 100
        if off >= j["num_rows_total"]:
            return out


def norm(s):
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def match(model, upstream, aliases):
    """Upstream slug for our model name, or None. Conservative: forks/finetunes rejected."""
    if model in aliases:
        return aliases[model]
    n, best = norm(model), None
    if len(n) < 4:
        return None
    for m in upstream:
        name = norm(m["name"])
        i = name.find(n)
        if i < 0 or not SUFFIX_OK.match(name[i + len(n):]):
            continue
        rest = len(name) - i - len(n)
        if best is None or rest < best[0]:
            best = (rest, m["slug"])
    return best and best[1]


def prices():
    """accel -> (usd_per_gpu_hour, cloud), cheapest on-demand across CLOUDS."""
    best = {}
    for cloud in CLOUDS:
        for r in csv.DictReader(io.StringIO(curl(SKY.format(cloud)))):
            try:
                p, n = float(r["Price"] or 0), float(r["AcceleratorCount"] or 0)
            except ValueError:
                continue
            a = r["AcceleratorName"]
            if p > 0 and n >= 1 and (a not in best or p / n < best[a][0]):
                best[a] = (round(p / n, 3), cloud)
    return best


def rent_price(gpu_slug, px):
    opts = [px[a] for a in RENT.get(gpu_slug, []) if a in px]
    return min(opts) if opts else None


def enrich(model_row, slug, up, gpus, compat, measured, px):
    rows = []
    by_gpu = defaultdict(list)
    for c in compat:
        if c["verdict"] in ("yes", "tight"):
            by_gpu[c["gpuSlug"]].append(c)
    order = {"FP16": 3, "Q8": 2, "Q4": 1}
    for g, cs in by_gpu.items():
        c = max(cs, key=lambda x: order.get(x["quantization"], 0))  # best quality that fits
        meas = [m for m in measured if m["gpuSlug"] == g]
        price = rent_price(g, px)
        tps = c["estimatedTokensPerSec"]
        rows.append({
            "gpu": gpus.get(g, {}).get("name", g), "gpu_slug": g, "vram_gb": gpus.get(g, {}).get("vramGb"),
            "quant": c["quantization"], "verdict": c["verdict"], "tok_s_est": tps,
            "tok_s_measured": max((m["tokensPerSec"] for m in meas), default=None),
            "measured_src": meas[0]["sourceUrl"] if meas else None,
            "usd_h": price and price[0], "cloud": price and price[1],
            "mtok_per_usd": round(tps * 3600 / price[0] / 1e6, 2) if tps and price else None,
        })
    rows.sort(key=lambda r: -(r["tok_s_measured"] or r["tok_s_est"] or 0))
    multi = None
    need = up.get("vramQ4Gb")
    if not any(r["usd_h"] for r in rows) and need:
        cands = []
        for a, v in MULTI:
            if a in px:
                n = math.ceil(need * 1.1 / v)  # +10% KV-cache/runtime headroom
                cands.append({"gpu": a, "count": n, "usd_h": round(n * px[a][0], 2), "cloud": px[a][1]})
        multi = min(cands, key=lambda x: x["usd_h"]) if cands else None
    return {
        "model": model_row["model"], "category": model_row.get("category"), "upstream_slug": slug,
        "hf_id": up.get("hfId"), "params": up.get("totalParameters"), "active_params": up.get("activeParameters"),
        "vram_q4_gb": need, "vram_q8_gb": up.get("vramQ8Gb"), "vram_fp16_gb": up.get("vramFp16Gb"),
        "hardware": rows, "multi_gpu_q4": multi,
    }


def fmt(v, suf=""):
    return "—" if v in (None, "") else f"{v}{suf}"


def fmt_params(v):
    return "—" if not v else f"{v / 1e9:.1f}B"


def render(out, n_local, sources_note):
    L = ["# Hardware fit, speed & rent price (PROTOTYPE)", "",
         f"{len(out)} of {n_local} local-runnable catalog models matched upstream data.",
         "`est.` tok/s = localai4 bandwidth estimate (single stream, decode); `meas.` = llama.cpp run.",
         "Quant = best quality that fits. $/h = cheapest on-demand per GPU in skypilot-catalog snapshot (not live).",
         sources_note, ""]
    for e in sorted(out, key=lambda e: (e["category"] or "", e["model"])):
        L += [f"## {e['model']} — {e['category']}", "",
              f"Upstream `{e['upstream_slug']}` ({fmt(e['hf_id'])}) · params {fmt_params(e['params'])} "
              f"active {fmt_params(e['active_params'])} · VRAM Q4/Q8/FP16 {fmt(e['vram_q4_gb'])}/"
              f"{fmt(e['vram_q8_gb'])}/{fmt(e['vram_fp16_gb'])} GB", ""]
        rentable = [r for r in e["hardware"] if r["usd_h"]]
        local = [r for r in e["hardware"] if not r["usd_h"]][:6]
        if rentable or local:
            L += ["| GPU | VRAM | Quant | tok/s est. | tok/s meas. | $/h | cloud | Mtok/$ |",
                  "|---|---|---|---|---|---|---|---|"]
            for r in rentable + local:
                L.append(f"| {r['gpu']} | {fmt(r['vram_gb'])} | {r['quant']}{'*' if r['verdict'] == 'tight' else ''} | "
                         f"{fmt(r['tok_s_est'])} | {fmt(r['tok_s_measured'])} | {fmt(r['usd_h'])} | "
                         f"{fmt(r['cloud'])} | {fmt(r['mtok_per_usd'])} |")
        if e["multi_gpu_q4"]:
            m = e["multi_gpu_q4"]
            L.append(f"No single rentable GPU fits. Q4 needs ≈ {m['count']}× {m['gpu']} "
                     f"≈ ${m['usd_h']}/h ({m['cloud']}); speed unknown.")
        if not e["hardware"] and not e["multi_gpu_q4"]:
            L.append("No fit data.")
        L.append("")
    return "\n".join(L)


def main():
    a = sys.argv[1:]
    if len(a) < 2:
        sys.exit(__doc__)
    src, outdir = Path(a[0]), Path(a[1])
    aliases = json.loads(Path(a[a.index("--aliases") + 1]).read_text()) if "--aliases" in a else {}
    ours = [json.loads(l) for l in src.read_text().splitlines() if l.strip()]
    local = [r for r in ours if r.get("local_runnable")]
    print("fetch: models/gpus/measured…", file=sys.stderr)
    upstream = hf_rows("models")
    up_by = {m["slug"]: m for m in upstream}
    gpus = {g["slug"]: g for g in hf_rows("gpus")}
    measured = hf_rows("measured_benchmarks")
    print("fetch: prices…", file=sys.stderr)
    px = prices()
    out = []
    for r in local:
        slug = match(r["model"], upstream, aliases)
        if not slug or slug not in up_by:
            continue
        print(f"  {r['model']} -> {slug}", file=sys.stderr)
        compat = hf_rows("compatibility", where=f"\"modelSlug\"='{slug}'")
        meas = [m for m in measured if m["modelSlug"] == slug]
        out.append(enrich(r, slug, up_by[slug], gpus, compat, meas, px))
    outdir.mkdir(parents=True, exist_ok=True)
    (outdir / "hardware-perf.jsonl").write_text("".join(json.dumps(e, ensure_ascii=False) + "\n" for e in out))
    note = "Sources: HF localai4/localai-hardware-dataset (CC-BY-4.0); skypilot-org/skypilot-catalog v8 (" + ", ".join(CLOUDS) + ")."
    (outdir / "hardware-perf.md").write_text(render(out, len(local), note))
    print(f"wrote {len(out)}/{len(local)} models -> {outdir}", file=sys.stderr)


if __name__ == "__main__":
    main()
