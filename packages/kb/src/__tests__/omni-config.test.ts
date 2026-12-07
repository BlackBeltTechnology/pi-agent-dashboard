// Tests for the `omni` config group + static no-dependency guard
// (change: add-omni-embedding-retrieval; test-plan #E18 merge, #E19 validation,
// #E35 no new dependency / no native extension). Exemplar: config-doctrine.test.ts.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULTS, loadConfig, validateConfig } from "../config.js";
import { searchOptsFromConfig } from "../search-opts.js";

let home: string;
let project: string;
let prevHome: string | undefined;

function writeGlobal(cfg: unknown): void {
  mkdirSync(join(home, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(home, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify(cfg));
}
function writeProject(cfg: unknown): void {
  mkdirSync(join(project, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(project, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify(cfg));
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "kb-omni-home-"));
  project = mkdtempSync(join(tmpdir(), "kb-omni-proj-"));
  prevHome = process.env.HOME;
  process.env.HOME = home;
});
afterEach(() => {
  if (prevHome === undefined) delete process.env.HOME;
  else process.env.HOME = prevHome;
  rmSync(home, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
});

describe("omni config merge (E18)", () => {
  it("defaults are OFF with the documented values", () => {
    expect(DEFAULTS.omni).toEqual({
      enabled: false,
      model: "ATH-MaaS/Ovis-Omni-Embedding-3B",
      unit: "chunk",
      candidateK: 50,
      fusion: { k: 60, denseWeight: 1 },
      queryTimeoutMs: 400,
      idleMinutes: 15,
      mediaRoots: [],
      sidecarCommand: "pi-omni-embed serve",
    });
  });

  it("(a) global omni.model + project {enabled:true} → enabled, global model, default fusion", () => {
    writeGlobal({ omni: { model: "M" } });
    writeProject({ omni: { enabled: true } });
    const cfg = loadConfig(project);
    expect(cfg.omni.enabled).toBe(true);
    expect(cfg.omni.model).toBe("M");
    expect(cfg.omni.fusion).toEqual({ k: 60, denseWeight: 1 });
  });

  it("(b) project {fusion:{k:100}} only → second-level merge keeps default denseWeight", () => {
    writeProject({ omni: { fusion: { k: 100 } } });
    const cfg = loadConfig(project);
    expect(cfg.omni.fusion).toEqual({ k: 100, denseWeight: 1 });
    expect(cfg.omni.enabled).toBe(false);
  });

  it("a global fusion field survives a project fusion field (both layers contribute)", () => {
    writeGlobal({ omni: { fusion: { denseWeight: 2 } } });
    writeProject({ omni: { fusion: { k: 100 } } });
    expect(loadConfig(project).omni.fusion).toEqual({ k: 100, denseWeight: 2 });
  });
});

describe("omni config validation (E19)", () => {
  const accepts = (omni: unknown) => expect(() => validateConfig({ omni } as never)).not.toThrow();
  const rejects = (omni: unknown, path: string) => expect(() => validateConfig({ omni } as never)).toThrow(path);

  it("candidateK: 1 accepted, 0 rejected naming omni.candidateK", () => {
    accepts({ candidateK: 1 });
    rejects({ candidateK: 0 }, "omni.candidateK");
  });
  it("fusion.denseWeight: 0 accepted, -0.1 rejected naming omni.fusion.denseWeight", () => {
    accepts({ fusion: { denseWeight: 0 } });
    rejects({ fusion: { denseWeight: -0.1 } }, "omni.fusion.denseWeight");
  });
  it("queryTimeoutMs: 1 accepted, 0 rejected naming omni.queryTimeoutMs", () => {
    accepts({ queryTimeoutMs: 1 });
    rejects({ queryTimeoutMs: 0 }, "omni.queryTimeoutMs");
  });
  it("rejects a non-integer candidateK, unknown unit, non-array mediaRoots, empty sidecarCommand", () => {
    rejects({ candidateK: 1.5 }, "omni.candidateK");
    rejects({ unit: "page" }, "omni.unit");
    rejects({ mediaRoots: "/tmp" }, "omni.mediaRoots");
    rejects({ sidecarCommand: " " }, "omni.sidecarCommand");
    rejects({ enabled: "yes" }, "omni.enabled");
  });
});

describe("searchOptsFromConfig carries the omni keys", () => {
  it("maps the config block; --hybrid override forces enabled only", () => {
    const cfg = loadConfig(project);
    const base = searchOptsFromConfig(cfg);
    expect(base.omni).toEqual({
      enabled: false,
      model: cfg.omni.model,
      unit: "chunk",
      candidateK: 50,
      queryTimeoutMs: 400,
      fusion: { k: 60, denseWeight: 1 },
    });
    const forced = searchOptsFromConfig(cfg, { overrides: { hybrid: true } });
    expect(forced.omni).toEqual({ ...base.omni, enabled: true });
  });
});

// --- E35: static guard — no new dependency, no native SQLite extension ---------
const PKG = fileURLToPath(new URL("../../", import.meta.url));

function srcFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    if (e === "__tests__" || e === "node_modules") continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...srcFiles(p));
    else if (/\.(ts|mts|mjs)$/.test(e)) out.push(p);
  }
  return out;
}

describe("no new dependency or native extension (E35)", () => {
  it("package.json declares no runtime dependencies", () => {
    const pkg = JSON.parse(readFileSync(join(PKG, "package.json"), "utf8"));
    expect(pkg.dependencies ?? {}).toEqual({});
  });

  it("no kb source loads a SQLite extension or imports a native/third-party module", () => {
    const offenders: string[] = [];
    for (const f of srcFiles(join(PKG, "src"))) {
      const text = readFileSync(f, "utf8");
      if (/loadExtension|enableLoadExtension|sqlite-vec|better-sqlite3/.test(text.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, ""))) offenders.push(`${f}: extension/native sqlite`);
      for (const m of text.matchAll(/(?:from|import)\s*\(?\s*["']([^"'./][^"']*)["']/g)) {
        if (!m[1].startsWith("node:")) offenders.push(`${f}: imports ${m[1]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
