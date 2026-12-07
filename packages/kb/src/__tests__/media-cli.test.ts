// CLI-level behaviour of `kb embed --media` and `kb omni-search` — change: add-omni-embedding-retrieval.
// test-plan #E44 (media roots, exit + stderr), #E46 (omni disabled → one-line hint, no spawn),
// #X10 (ffmpeg/ffprobe absent → image embedded, audio failed with doctor hint, exit ≠ 0), #E45 (end to end).
// cli.ts runs main() on import, so it is spawned (async: the fake sidecar lives in this process).
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULTS } from "../config.js";
import { embedUnits } from "../embed.js";
import { sidecarConfigHash } from "../embedder.js";
import { embedMedia } from "../media.js";
import { SqliteFtsStore } from "../sqlite-store.js";
import { SqliteVectorStore } from "../vector-store.js";
import { FakeEmbedder, hashVec, startFakeSidecar, writeCorpus, type FakeSidecar } from "./helpers/omni-fixtures.js";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const PKG = join(REPO, "packages", "kb");
const TSX = join(REPO, "node_modules", "tsx", "dist", "cli.mjs");
const MODEL = DEFAULTS.omni.model;
const ALL = { text: true, image: true, audio: true, video: true };

let proj: string;
let home: string;
let stateDir: string;
let mediaDir: string;
let dbPath: string;
let cfgPath: string;
let sc: FakeSidecar | undefined;

function cli(args: string[], env: Record<string, string> = {}): Promise<{ status: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [TSX, "src/cli.ts", ...args, "--cwd", proj], {
      cwd: PKG,
      env: { ...process.env, NODE_OPTIONS: "--experimental-sqlite", HOME: home, OMNI_EMBED_STATE_DIR: stateDir, ...env },
    });
    let stdout = "", stderr = "";
    p.stdout.on("data", (d) => (stdout += d));
    p.stderr.on("data", (d) => (stderr += d));
    p.on("close", (code) => resolve({ status: code ?? -1, stdout, stderr }));
  });
}
const writeCfg = (omni?: object) => writeFileSync(cfgPath, JSON.stringify({ sources: [{ kind: "filesystem", ref: "docs" }], dbPath: ".pi/dashboard/kb/index.db", ...(omni ? { omni } : {}) }));
const wipePlane = () => rmSync(`${dbPath}.vec.db`, { force: true });

beforeAll(async () => {
  proj = mkdtempSync(join(tmpdir(), "kb-media-cli-"));
  home = mkdtempSync(join(tmpdir(), "kb-media-home-"));
  stateDir = join(home, "run");
  mediaDir = join(proj, "media");
  mkdirSync(join(proj, ".pi", "dashboard"), { recursive: true });
  mkdirSync(mediaDir, { recursive: true });
  writeCorpus(join(proj, "docs"), 6);
  cfgPath = join(proj, ".pi", "dashboard", "knowledge_base.json");
  dbPath = join(proj, ".pi", "dashboard", "kb", "index.db");
  writeCfg();
  const r = await cli(["index"]);
  if (r.status !== 0) throw new Error(`index failed: ${r.stderr}`);
}, 60_000);
afterAll(async () => {
  await sc?.close();
  rmSync(proj, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

async function startSidecar(validated = ALL): Promise<FakeSidecar> {
  sc = await startFakeSidecar({ model: MODEL, dim: 32, validated });
  sc.publish(stateDir, { configHash: sidecarConfigHash(MODEL, [mediaDir]) });
  return sc;
}
const stopSidecar = async () => {
  await sc?.close();
  sc = undefined;
  rmSync(stateDir, { recursive: true, force: true });
};

describe("kb embed --media", () => {
  it("E44: a directory outside omni.mediaRoots → exit ≠ 0, stderr names omni.mediaRoots, no sidecar is spawned", async () => {
    writeCfg(); // mediaRoots defaults to []
    wipePlane();
    writeFileSync(join(mediaDir, "a.png"), "x");
    const r = await cli(["embed", "--media", mediaDir, "--set", "s"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("omni.mediaRoots");
    expect(existsSync(stateDir)).toBe(false);
  }, 60_000);

  it("needs --set", async () => {
    writeCfg({ mediaRoots: [mediaDir] });
    const r = await cli(["embed", "--media", mediaDir]);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("--set");
  }, 60_000);

  it("embeds an image through the sidecar and a rerun embeds nothing", async () => {
    writeCfg({ mediaRoots: [mediaDir] });
    wipePlane();
    rmSync(join(mediaDir, "a.png"), { force: true });
    writeFileSync(join(mediaDir, "only.png"), "x");
    await startSidecar();
    const first = await cli(["embed", "--media", mediaDir, "--set", "s"]);
    expect(first.status, first.stderr).toBe(0);
    expect(first.stdout).toMatch(/1 embedded, 0 unchanged/);
    const calls = sc!.embedCalls;
    const again = await cli(["embed", "--media", mediaDir, "--set", "s"]);
    expect(again.status, again.stderr).toBe(0);
    expect(again.stdout).toMatch(/0 embedded, 1 unchanged/);
    expect(sc!.embedCalls).toBe(calls);
    await stopSidecar();
    rmSync(join(mediaDir, "only.png"));
  }, 60_000);

  it("X10: ffprobe/ffmpeg missing (empty PATH) → png embedded, mp3 failed with the doctor hint, exit ≠ 0 and the summary counts the failure", async () => {
    writeCfg({ mediaRoots: [mediaDir] });
    wipePlane();
    writeFileSync(join(mediaDir, "p.png"), "x");
    writeFileSync(join(mediaDir, "s.mp3"), "x");
    await startSidecar();
    const empty = join(home, "empty-path");
    mkdirSync(empty, { recursive: true });
    const r = await cli(["embed", "--media", mediaDir, "--set", "s"], { PATH: empty });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("pi-omni-embed doctor");
    expect(r.stdout).toMatch(/1 embedded, 0 unchanged, 0 skipped-unvalidated, 1 failed/);
    const vs = new SqliteVectorStore(`${dbPath}.vec.db`, { create: false });
    expect(vs.list(MODEL, "media").map((m) => m.modality)).toEqual(["image"]);
    vs.close();
    await stopSidecar();
    rmSync(join(mediaDir, "p.png"));
    rmSync(join(mediaDir, "s.mp3"));
  }, 60_000);
});

describe("kb omni-search", () => {
  it("E46: omni disabled → exit ≠ 0 with a one-line enable hint; the sidecar command is never spawned", async () => {
    const log = join(home, "spawned.log");
    const script = join(home, "spy-sidecar.mjs");
    writeFileSync(script, `import { appendFileSync } from "node:fs"; appendFileSync(${JSON.stringify(log)}, "spawned\\n");`);
    writeCfg({ enabled: false, sidecarCommand: `${process.execPath} ${script}` });
    rmSync(stateDir, { recursive: true, force: true });
    const r = await cli(["omni-search", "tunnel gateway"]);
    expect(r.status).not.toBe(0);
    const lines = r.stderr.trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/omni.*enabled/);
    expect(existsSync(log)).toBe(false);
    expect(existsSync(stateDir)).toBe(false);
  }, 60_000);

  it("E45: --modality audio prints only audio hits with `#t=start-end`", async () => {
    writeCfg({ enabled: true, mediaRoots: [mediaDir] });
    wipePlane();
    writeFileSync(join(mediaDir, "talk.mp3"), "x");
    writeFileSync(join(mediaDir, "pic.png"), "x");
    const e = new FakeEmbedder(MODEL, 32, { validated: ALL, vectorFor: (it) => ("path" in it ? hashVec("tunnel gateway recording", 32) : undefined) });
    const fts = new SqliteFtsStore(dbPath);
    fts.init();
    const vs = new SqliteVectorStore(`${dbPath}.vec.db`);
    await embedUnits(fts, vs, e, { unit: "chunk" });
    await embedMedia(vs, e, { dir: mediaDir, set: "calls", mediaRoots: [mediaDir], probe: { duration: async () => 65, pdfPages: async () => 1 } });
    vs.close();
    fts.close();
    await startSidecar();
    const r = await cli(["omni-search", "tunnel gateway", "--modality", "audio", "--no-reindex"]);
    expect(r.status, r.stderr).toBe(0);
    const lines = r.stdout.trim().split("\n");
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(l).toMatch(/talk\.mp3#t=\d+(\.\d+)?-\d+(\.\d+)? :: audio\//);
    const all = await cli(["omni-search", "tunnel gateway", "--no-reindex", "--limit", "30"]);
    expect(all.stdout).toMatch(/:: text\//);
    expect(all.stdout).toMatch(/:: image\//);
    const missing = await cli(["omni-search", "tunnel gateway", "--modality", "hologram"]);
    expect(missing.status).toBe(2);
    expect(readFileSync(cfgPath, "utf8")).toContain("mediaRoots");
    await stopSidecar();
  }, 60_000);
});
