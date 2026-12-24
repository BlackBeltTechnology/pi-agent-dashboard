import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchWithRetry,
  main,
  matchModel,
  parseCsv,
} from "../../.pi/skills/youtube-srt/scripts/enrich-hardware.js";

/** Catalog hardware enrichment (youtube-srt skill, stage 2). Every network call is faked. */

describe("matchModel", () => {
  const upstream = [
    { slug: "acme-nova-9b-abliterated", name: "Nova 9B Abliterated" },
    { slug: "acme-nova-9b-it", name: "Acme: Nova 9B Instruct" },
    { slug: "acme-nova-9b", name: "Acme: Nova 9B" },
  ];

  it("prefers the closest name and rejects forks", () => {
    expect(matchModel("Nova 9B", upstream)).toBe("acme-nova-9b");
    expect(matchModel("Nova 9B", upstream.slice(0, 1))).toBeNull();
  });

  it("ignores names too short to be distinctive, unless aliased", () => {
    expect(matchModel("Nov", upstream)).toBeNull();
    expect(matchModel("Nov", upstream, { Nov: "acme-nova-9b" })).toBe("acme-nova-9b");
  });
});

describe("parseCsv", () => {
  it("handles quoted commas, escaped quotes, line breaks and CRLF", () => {
    expect(parseCsv('a,b\r\n"x, ""y""\nz",2\r\n\r\n')).toEqual([{ a: 'x, "y"\nz', b: "2" }]);
  });
});

describe("fetchWithRetry", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("retries a dropped connection and an HTTP error", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("reset"))
      .mockResolvedValueOnce(new Response("busy", { status: 503 }))
      .mockResolvedValueOnce(new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchWithRetry("https://x.test", 3, 0)).resolves.toBe("ok");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("gives up with the URL in the message", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("reset")));
    await expect(fetchWithRetry("https://x.test", 2, 0)).rejects.toThrow("after 2 tries: https://x.test");
  });
});

describe("main", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "enrich-hardware-"));
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  const tables: Record<string, Record<string, unknown>[]> = {
    models: [
      { slug: "nova-9b", name: "Nova 9B", totalParameters: 9e9, vramQ4Gb: 6 },
      { slug: "giant-1t", name: "Giant 1T", totalParameters: 1e12, vramQ4Gb: 600 },
    ],
    gpus: [
      { slug: "rtx-4090", name: "RTX 4090", vramGb: 24 },
      { slug: "mac-m4", name: "Mac M4", vramGb: 32 },
    ],
    measured_benchmarks: [
      { modelSlug: "nova-9b", gpuSlug: "mac-m4", tokensPerSec: 150, sourceUrl: "https://bench.test" },
    ],
    "nova-9b": [
      { gpuSlug: "rtx-4090", verdict: "yes", quantization: "Q4", estimatedTokensPerSec: 200 },
      { gpuSlug: "rtx-4090", verdict: "tight", quantization: "Q8", estimatedTokensPerSec: 100 },
      { gpuSlug: "rtx-4090", verdict: "no", quantization: "FP16", estimatedTokensPerSec: 50 },
      { gpuSlug: "mac-m4", verdict: "yes", quantization: "Q8", estimatedTokensPerSec: 40 },
    ],
    "giant-1t": [],
  };
  const csv: Record<string, string> = {
    vast: "AcceleratorName,AcceleratorCount,Price\nRTX4090,2,0.80\nH100-SXM,1,2.00\n",
    runpod: "AcceleratorName,AcceleratorCount,Price\nRTX4090,1,0.50\n,,0.10\n",
    lambda: "AcceleratorName,AcceleratorCount,Price\nRTX4090,1,\n",
  };
  /** Serves one row per page, so paging is exercised as well. */
  const fakeFetch = async (raw: string): Promise<string> => {
    const url = new URL(raw);
    const cloud = /\/(\w+)\/vms\.csv$/.exec(url.pathname)?.[1];
    if (cloud) return csv[cloud];
    const slug = /'(.+)'/.exec(url.searchParams.get("where") ?? "")?.[1];
    const all = tables[slug ?? url.searchParams.get("config") ?? ""];
    const page = Number(url.searchParams.get("offset")) / 100;
    return JSON.stringify({
      rows: all.slice(page, page + 1).map((row) => ({ row })),
      num_rows_total: all.length * 100,
    });
  };

  it("writes fit, speed and the cheapest price per GPU for local models only", async () => {
    const source = join(dir, "models.jsonl");
    const catalog = [
      { model: "Nova 9B", category: "llm", local_runnable: true },
      { model: "Giant 1T", category: "llm", local_runnable: true },
      { model: "Unknown Model", category: "llm", local_runnable: true },
      { model: "Nova 9B", category: "llm", local_runnable: false },
    ];
    writeFileSync(source, catalog.map((row) => JSON.stringify(row)).join("\n"));

    expect(await main([source, join(dir, "out")], fakeFetch)).toBe(0);

    const [nova, giant, ...rest] = readFileSync(join(dir, "out/hardware-perf.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(rest).toEqual([]);
    // Measured speed (150) outranks a higher-priced estimate (100); Q8 beats Q4 where both fit.
    expect(nova.hardware).toMatchObject([
      { gpu: "Mac M4", tok_s_est: 40, tok_s_measured: 150, usd_h: null, mtok_per_usd: null },
      { gpu: "RTX 4090", quant: "Q8", verdict: "tight", usd_h: 0.4, cloud: "vast", mtok_per_usd: 0.9 },
    ]);
    expect(nova.multi_gpu_q4).toBeNull();
    expect(giant.multi_gpu_q4).toEqual({ gpu: "H100-SXM", count: 9, usd_h: 18, cloud: "vast" });

    const markdown = readFileSync(join(dir, "out/hardware-perf.md"), "utf8");
    expect(markdown).toContain("2 of 3 local-runnable catalog models matched");
    expect(markdown).toContain("| RTX 4090 | 24 | Q8* | 100 | — | 0.4 | vast | 0.9 |");
    expect(markdown).toContain("Q4 needs ≈ 9× H100-SXM ≈ $18/h (vast)");
  });

  it("rejects wrong arguments before any request", async () => {
    const fetchText = vi.fn();
    expect(await main(["only-one"], fetchText)).toBe(1);
    expect(await main(["a", "b", "--nope"], fetchText)).toBe(1);
    expect(fetchText).not.toHaveBeenCalled();
  });
});
