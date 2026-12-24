/**
 * PROTOTYPE: enrich the docs/models catalog with hardware fit, speed and rent price.
 *
 * Sources (public, no API key):
 *   - HF localai4/localai-hardware-dataset (CC-BY-4.0): models, gpus, compatibility
 *     (fit verdict + *estimated* tok/s), measured_benchmarks (llama.cpp, measured tok/s).
 *   - skypilot-org/skypilot-catalog v8 vms.csv: on-demand $/h for vast, runpod, lambda.
 *
 * Node built-ins only: `npx tsx` does not install a skill's dependencies.
 */
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const USAGE = `Usage: npx --yes tsx enrich-hardware.ts <models.jsonl> <out-dir> [--aliases aliases.json]
Writes <out-dir>/hardware-perf.jsonl and <out-dir>/hardware-perf.md.
aliases.json maps a catalog model name to an upstream slug: {"Our Name": "upstream-slug"}`;

const DATASET = "localai4/localai-hardware-dataset";
const HF = "https://datasets-server.huggingface.co";
const SKY = "https://raw.githubusercontent.com/skypilot-org/skypilot-catalog/master/catalogs/v8";
const CLOUDS = ["vast", "runpod", "lambda"];
const PAGE = 100;

/** localai gpu slug -> skypilot AcceleratorName(s). Only GPUs you can rent. */
const RENT: Record<string, string[]> = {
  "rtx-3060-12gb": ["RTX3060"],
  "rtx-3090": ["RTX3090"],
  "rtx-4060": ["RTX4060"],
  "rtx-4070": ["RTX4070"],
  "rtx-4090": ["RTX4090"],
  "rtx-5070": ["RTX5070"],
  "rtx-5090": ["RTX5090"],
  "nvidia-a4000": ["RTXA4000"],
  "nvidia-a5000": ["RTXA5000"],
  "nvidia-a6000": ["RTXA6000", "A6000"],
  "nvidia-rtx-6000-ada": ["RTX6000-Ada"],
  "nvidia-l4": ["L4"],
  "nvidia-l40": ["L40"],
  "nvidia-l40s": ["L40S"],
  "nvidia-a100-40gb-pcie": ["A100"],
  "nvidia-a100-80gb-sxm4": ["A100-80GB-SXM", "A100-80GB"],
  "nvidia-h100-pcie-80gb": ["H100"],
  "nvidia-h100-sxm5-80gb": ["H100-SXM", "H100"],
  "nvidia-h200-sxm-141gb": ["H200-SXM", "H200"],
  "amd-instinct-mi300x": ["MI300X"],
  "nvidia-rtx-pro-6000-blackwell": ["RTXPRO6000", "RTXPRO6000WS"],
};
/** Datacenter cards for multi-GPU sizing when nothing fits on one card: [accelerator, VRAM GB]. */
const MULTI: [string, number][] = [
  ["H100-SXM", 80],
  ["H200-SXM", 141],
  ["MI300X", 192],
  ["B200", 180],
];
/** Suffix allowed after our model name inside an upstream name (size/variant noise, not forks). */
const SUFFIX_OK = /^(\d+b)?(a\d+b)?(it|instruct|reasoning|bf16|fp8)*$/;
const QUANT_ORDER: Record<string, number> = { FP16: 3, Q8: 2, Q4: 1 };

type FetchText = (url: string) => Promise<string>;
type Prices = Map<string, { usd: number; cloud: string }>;

interface CatalogModel {
  model: string;
  category?: string | null;
  local_runnable?: boolean | null;
}
interface UpstreamModel {
  slug: string;
  name: string;
  hfId?: string | null;
  totalParameters?: number | null;
  activeParameters?: number | null;
  vramQ4Gb?: number | null;
  vramQ8Gb?: number | null;
  vramFp16Gb?: number | null;
}
interface Gpu {
  slug: string;
  name: string;
  vramGb: number | null;
}
interface Compat {
  gpuSlug: string;
  verdict: string;
  quantization: string;
  estimatedTokensPerSec: number | null;
}
interface Measured {
  modelSlug: string;
  gpuSlug: string;
  tokensPerSec: number;
  sourceUrl: string | null;
}
interface Upstream {
  gpus: Map<string, Gpu>;
  compat: Compat[];
  measured: Measured[];
  prices: Prices;
}

const round = (value: number, digits: number): number => Number(value.toFixed(digits));

/** GET with backoff: the HF datasets-server drops connections under bursts. */
export async function fetchWithRetry(url: string, tries = 5, baseDelayMs = 1000): Promise<string> {
  let lastError: unknown;
  for (let attempt = 0; attempt < tries; attempt++) {
    if (attempt > 0) await sleep(baseDelayMs * 2 ** (attempt - 1));
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error(`fetch failed after ${tries} tries: ${url}`, { cause: lastError });
}

async function hfRows<T>(fetchText: FetchText, config: string, where?: string): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const query = new URLSearchParams({
      dataset: DATASET,
      config,
      split: "train",
      offset: String(offset),
      length: String(PAGE),
    });
    if (where) query.set("where", where);
    const page = JSON.parse(await fetchText(`${HF}/${where ? "filter" : "rows"}?${query}`)) as {
      rows: { row: T }[];
      num_rows_total: number;
    };
    rows.push(...page.rows.map((entry) => entry.row));
    if (offset + PAGE >= page.num_rows_total) return rows;
  }
}

/** CSV with a header line and double-quoted fields (the SkyPilot files quote commas and line breaks). */
export function parseCsv(text: string): Record<string, string>[] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;
  const endRecord = () => {
    record.push(field);
    if (record.length > 1 || field !== "") records.push(record);
    record = [];
    field = "";
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      record.push(field);
      field = "";
    } else if (char === "\n") endRecord();
    else if (char !== "\r") field += char;
  }
  endRecord();
  const [header = [], ...body] = records;
  return body.map((values) => Object.fromEntries(header.map((name, i) => [name, values[i] ?? ""])));
}

const normalize = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Upstream slug for our model name, or null. Conservative: forks and finetunes are rejected. */
export function matchModel(
  model: string,
  upstream: Pick<UpstreamModel, "slug" | "name">[],
  aliases: Record<string, string> = {},
): string | null {
  if (Object.hasOwn(aliases, model)) return aliases[model];
  const wanted = normalize(model);
  if (wanted.length < 4) return null;
  let best: { extra: number; slug: string } | null = null;
  for (const candidate of upstream) {
    const name = normalize(candidate.name ?? "");
    const at = name.indexOf(wanted);
    if (at < 0 || !SUFFIX_OK.test(name.slice(at + wanted.length))) continue;
    const extra = name.length - at - wanted.length;
    if (!best || extra < best.extra) best = { extra, slug: candidate.slug };
  }
  return best?.slug ?? null;
}

/** Cheapest on-demand price per GPU-hour for each accelerator across CLOUDS. */
async function loadPrices(fetchText: FetchText): Promise<Prices> {
  const best: Prices = new Map();
  for (const cloud of CLOUDS) {
    for (const row of parseCsv(await fetchText(`${SKY}/${cloud}/vms.csv`))) {
      const price = Number(row.Price);
      const count = Number(row.AcceleratorCount);
      if (!(price > 0 && count >= 1)) continue;
      const known = best.get(row.AcceleratorName);
      if (!known || price / count < known.usd) {
        best.set(row.AcceleratorName, { usd: round(price / count, 3), cloud });
      }
    }
  }
  return best;
}

function rentPrice(gpuSlug: string, prices: Prices) {
  return (RENT[gpuSlug] ?? [])
    .flatMap((name) => prices.get(name) ?? [])
    .sort((a, b) => a.usd - b.usd || (a.cloud < b.cloud ? -1 : 1))[0];
}

/** Cheapest set of identical datacenter cards that holds the Q4 weights plus 10% runtime headroom. */
function sizeMultiGpu(vramQ4Gb: number, prices: Prices) {
  return (
    MULTI.flatMap(([gpu, vram]) => {
      const price = prices.get(gpu);
      if (!price) return [];
      const count = Math.ceil((vramQ4Gb * 1.1) / vram);
      return [{ gpu, count, usd_h: round(count * price.usd, 2), cloud: price.cloud }];
    }).sort((a, b) => a.usd_h - b.usd_h)[0] ?? null
  );
}

/** Highest-quality quantisation that fits, per GPU. */
function bestFits(compat: Compat[]): Map<string, Compat> {
  const byGpu = new Map<string, Compat>();
  for (const entry of compat) {
    if (entry.verdict !== "yes" && entry.verdict !== "tight") continue;
    const kept = byGpu.get(entry.gpuSlug);
    if (!kept || (QUANT_ORDER[entry.quantization] ?? 0) > (QUANT_ORDER[kept.quantization] ?? 0)) {
      byGpu.set(entry.gpuSlug, entry);
    }
  }
  return byGpu;
}

function hardwareRows({ gpus, compat, measured, prices }: Upstream) {
  const rows = [...bestFits(compat)].map(([slug, fit]) => {
    const runs = measured.filter((run) => run.gpuSlug === slug);
    const price = rentPrice(slug, prices);
    const tokS = fit.estimatedTokensPerSec;
    return {
      gpu: gpus.get(slug)?.name ?? slug,
      gpu_slug: slug,
      vram_gb: gpus.get(slug)?.vramGb ?? null,
      quant: fit.quantization,
      verdict: fit.verdict,
      tok_s_est: tokS,
      tok_s_measured: runs.length ? Math.max(...runs.map((run) => run.tokensPerSec)) : null,
      measured_src: runs[0]?.sourceUrl ?? null,
      usd_h: price?.usd ?? null,
      cloud: price?.cloud ?? null,
      mtok_per_usd: tokS && price ? round((tokS * 3600) / price.usd / 1e6, 2) : null,
    };
  });
  const speed = (row: (typeof rows)[number]) => row.tok_s_measured || row.tok_s_est || 0;
  return rows.sort((a, b) => speed(b) - speed(a));
}

function enrich(ours: CatalogModel, up: UpstreamModel, data: Upstream) {
  const hardware = hardwareRows(data);
  const rentable = hardware.some((row) => row.usd_h);
  return {
    model: ours.model,
    category: ours.category ?? null,
    upstream_slug: up.slug,
    hf_id: up.hfId ?? null,
    params: up.totalParameters ?? null,
    active_params: up.activeParameters ?? null,
    vram_q4_gb: up.vramQ4Gb ?? null,
    vram_q8_gb: up.vramQ8Gb ?? null,
    vram_fp16_gb: up.vramFp16Gb ?? null,
    hardware,
    multi_gpu_q4: !rentable && up.vramQ4Gb ? sizeMultiGpu(up.vramQ4Gb, data.prices) : null,
  };
}

type Enriched = ReturnType<typeof enrich>;

const cell = (value: string | number | null): string => (value === null || value === "" ? "—" : String(value));
const billions = (value: number | null): string => (value ? `${(value / 1e9).toFixed(1)}B` : "—");
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function renderModel(entry: Enriched): string[] {
  const vram = [entry.vram_q4_gb, entry.vram_q8_gb, entry.vram_fp16_gb].map(cell).join("/");
  const lines = [
    `## ${entry.model} — ${entry.category}`,
    "",
    `Upstream \`${entry.upstream_slug}\` (${cell(entry.hf_id)}) · params ${billions(entry.params)} ` +
      `active ${billions(entry.active_params)} · VRAM Q4/Q8/FP16 ${vram} GB`,
    "",
  ];
  const rows = [
    ...entry.hardware.filter((row) => row.usd_h),
    ...entry.hardware.filter((row) => !row.usd_h).slice(0, 6),
  ];
  if (rows.length) {
    lines.push("| GPU | VRAM | Quant | tok/s est. | tok/s meas. | $/h | cloud | Mtok/$ |", "|---|---|---|---|---|---|---|---|");
  }
  for (const row of rows) {
    const quant = `${row.quant}${row.verdict === "tight" ? "*" : ""}`;
    const cells = [row.vram_gb, quant, row.tok_s_est, row.tok_s_measured, row.usd_h, row.cloud, row.mtok_per_usd];
    lines.push(`| ${row.gpu} | ${cells.map(cell).join(" | ")} |`);
  }
  const multi = entry.multi_gpu_q4;
  if (multi) {
    lines.push(
      `No single rentable GPU fits. Q4 needs ≈ ${multi.count}× ${multi.gpu} ≈ $${multi.usd_h}/h (${multi.cloud}); speed unknown.`,
    );
  } else if (!rows.length) lines.push("No fit data.");
  return [...lines, ""];
}

function render(entries: Enriched[], localCount: number): string {
  const sorted = [...entries].sort(
    (a, b) => compare(a.category ?? "", b.category ?? "") || compare(a.model, b.model),
  );
  return [
    "# Hardware fit, speed & rent price (PROTOTYPE)",
    "",
    `${entries.length} of ${localCount} local-runnable catalog models matched upstream data.`,
    "`est.` tok/s = localai4 bandwidth estimate (single stream, decode); `meas.` = llama.cpp run.",
    "Quant = best quality that fits. $/h = cheapest on-demand per GPU in skypilot-catalog snapshot (not live).",
    `Sources: HF ${DATASET} (CC-BY-4.0); skypilot-org/skypilot-catalog v8 (${CLOUDS.join(", ")}).`,
    "",
    ...sorted.flatMap(renderModel),
  ].join("\n");
}

export async function main(argv: string[], fetchText: FetchText = fetchWithRetry): Promise<number> {
  let args: { source: string; outDir: string; aliasFile?: string };
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { aliases: { type: "string" } },
    });
    if (positionals.length !== 2) throw new Error("expected <models.jsonl> and <out-dir>");
    args = { source: positionals[0], outDir: positionals[1], aliasFile: values.aliases };
  } catch (error) {
    console.error(`${(error as Error).message}\n${USAGE}`);
    return 1;
  }
  const aliases = args.aliasFile
    ? (JSON.parse(readFileSync(args.aliasFile, "utf8")) as Record<string, string>)
    : {};
  const local = readFileSync(args.source, "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as CatalogModel)
    .filter((row) => row.local_runnable);

  console.error("fetch: models/gpus/measured…");
  const upstream = await hfRows<UpstreamModel>(fetchText, "models");
  const bySlug = new Map(upstream.map((model) => [model.slug, model]));
  const gpus = new Map((await hfRows<Gpu>(fetchText, "gpus")).map((gpu) => [gpu.slug, gpu]));
  const measured = await hfRows<Measured>(fetchText, "measured_benchmarks");
  console.error("fetch: prices…");
  const prices = await loadPrices(fetchText);

  const entries: Enriched[] = [];
  for (const ours of local) {
    const up = bySlug.get(matchModel(ours.model, upstream, aliases) ?? "");
    if (!up) continue;
    console.error(`  ${ours.model} -> ${up.slug}`);
    const compat = await hfRows<Compat>(fetchText, "compatibility", `"modelSlug"='${up.slug}'`);
    const runs = measured.filter((run) => run.modelSlug === up.slug);
    entries.push(enrich(ours, up, { gpus, compat, measured: runs, prices }));
  }

  mkdirSync(args.outDir, { recursive: true });
  writeFileSync(
    join(args.outDir, "hardware-perf.jsonl"),
    entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""),
  );
  writeFileSync(join(args.outDir, "hardware-perf.md"), render(entries, local.length));
  console.error(`wrote ${entries.length}/${local.length} models -> ${args.outDir}`);
  return 0;
}

// Real paths on both sides: a symlinked skill folder must still count as a direct run.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error);
      process.exitCode = 1;
    },
  );
}
