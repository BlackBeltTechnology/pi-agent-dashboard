// Shared fixtures for cli-hybrid.test.ts and its budget sibling: a temp project + HOME, the spawned `kb` CLI,
// config writer and vector-plane seeding. See change: migrate-budget-assertions.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULTS } from "../../config.js";
import { embedUnits } from "../../embed.js";
import { SqliteFtsStore } from "../../sqlite-store.js";
import { SqliteVectorStore } from "../../vector-store.js";
import { FakeEmbedder, writeCorpus } from "./omni-fixtures.js";

const REPO = fileURLToPath(new URL("../../../../../", import.meta.url));
const PKG = join(REPO, "packages", "kb");
const TSX = join(REPO, "node_modules", "tsx", "dist", "cli.mjs");
export const MODEL = DEFAULTS.omni.model;

export interface CliProject { proj: string; home: string; stateDir: string; dbPath: string; cfgPath: string }

/** Spawn `src/cli.ts` async (the fake sidecar lives in the test process). `ms` = spawn → close. */
export function runCli(p: CliProject, args: string[], env: Record<string, string> = {}): Promise<{ status: number; stdout: string; stderr: string; ms: number }> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const c = spawn(process.execPath, [TSX, "src/cli.ts", ...args, "--cwd", p.proj], {
      cwd: PKG,
      env: { ...process.env, NODE_OPTIONS: "--experimental-sqlite", HOME: p.home, OMNI_EMBED_STATE_DIR: p.stateDir, ...env },
    });
    let stdout = "", stderr = "";
    c.stdout.on("data", (d) => (stdout += d));
    c.stderr.on("data", (d) => (stderr += d));
    c.on("close", (code) => resolve({ status: code ?? -1, stdout, stderr, ms: performance.now() - t0 }));
  });
}

export const writeCfgFile = (cfgPath: string, omni?: object): void =>
  writeFileSync(cfgPath, JSON.stringify({ sources: [{ kind: "filesystem", ref: "docs" }], dbPath: ".pi/dashboard/kb/index.db", ...(omni ? { omni } : {}) }));

/** Temp project with an 8-doc corpus, default config, and a first `kb index`. */
export async function setupCliProject(): Promise<CliProject> {
  const proj = mkdtempSync(join(tmpdir(), "kb-cli-hybrid-"));
  const home = mkdtempSync(join(tmpdir(), "kb-cli-home-"));
  mkdirSync(join(proj, ".pi", "dashboard"), { recursive: true });
  writeCorpus(join(proj, "docs"), 8);
  const p: CliProject = {
    proj,
    home,
    stateDir: join(home, "run"),
    dbPath: join(proj, ".pi", "dashboard", "kb", "index.db"),
    cfgPath: join(proj, ".pi", "dashboard", "knowledge_base.json"),
  };
  writeCfgFile(p.cfgPath);
  const r = await runCli(p, ["index"]);
  if (r.status !== 0) throw new Error(`index failed: ${r.stderr}`);
  return p;
}

/** Seed the vector plane in-process for the default model (what `kb embed` would have built). */
export async function seedVectorPlane(dbPath: string): Promise<void> {
  const fts = new SqliteFtsStore(dbPath);
  fts.init();
  const vs = new SqliteVectorStore(`${dbPath}.vec.db`);
  await embedUnits(fts, vs, new FakeEmbedder(MODEL, 32), { unit: "chunk" });
  vs.close();
  fts.close();
}
