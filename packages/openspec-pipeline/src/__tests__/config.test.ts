/**
 * Config resolver (SEAM-R): S9–S32. Cases run through `runConfig` (the exact code path of
 * `openspec-pipeline config`), plus real-subprocess checks where the exit code / PATH matter.
 * See change: add-portable-openspec-pipeline (test-plan #S9–#S32).
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { commandsHashOf, IN_PLACE_BASE_REF_MARKER } from "../config.ts";
import { CONFIG_SCHEMA, toJsonSchema } from "../schema.ts";
import {
  BASE,
  cfg,
  HASH_RE,
  installEngDisciplines,
  type Json,
  makeProject,
  merge,
  type Project,
  resolved,
  tmpDir,
} from "./helpers/config-fixture.ts";
import { ensureDist, PKG_DIR, runCli } from "./helpers/dist.ts";
import { makeGitShim } from "./helpers/git-shim.ts";

const projects: Project[] = [];
function proj(config: unknown): Project {
  const p = makeProject(config);
  projects.push(p);
  return p;
}
afterEach(() => {
  for (const p of projects.splice(0)) p.dispose();
});
beforeAll(() => ensureDist());

/** Resolve `over` merged onto BASE; returns the runner result. */
function run(over: Json, argv: string[] = ["--json"]) {
  return cfg(proj(merge(BASE, over)), argv);
}
const ok = (over: Json, argv?: string[]) => {
  const r = run(over, argv);
  expect(r.stderr).toBe("");
  expect(r.code).toBe(0);
  return JSON.parse(r.stdout) as Json & { git: Json; isolation: Json; review: { local: Json; remote: Json }; tests: { levels: Record<string, Json> } };
};

describe("S9 unknown key", () => {
  it("config {version:1,isolaton:{}} → non-zero, stderr names isolaton (subprocess)", () => {
    const p = proj({ version: 1, isolaton: {} });
    const r = runCli(["config", "--json"], { cwd: p.root, env: { ...process.env, HOME: p.home } });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("isolaton");
  });
});

describe("S10 every consumed key accepted", () => {
  it("sets pushInPlace, botLogins, baselineFile, deps.enabled, indexFile, stateFile, ciTools", () => {
    const out = ok({
      git: { pushInPlace: true },
      review: { remote: { botLogins: ["bot[bot]"] } },
      gates: { codeql: { baselineFile: "b.json" }, deps: { enabled: false } },
      mockups: { indexFile: "mockups/AGENTS.md" },
      harness: { stateFile: ".h.json" },
      forge: { ciTools: { listRuns: "a.ts", showFailedRun: "b.ts" } },
    });
    expect(out.git.pushInPlace).toBe(true);
    expect(out.review.remote.botLogins).toEqual(["bot[bot]"]);
  });
});

const KEY_LIST = [
  "version",
  "git.remote",
  "git.baseBranch",
  "git.baseRef",
  "git.branchTemplate",
  "git.commitTemplate",
  "git.integrate",
  "git.conflictRecipes",
  "git.pushInPlace",
  "isolation.mode",
  "isolation.worktreeDir",
  "isolation.worktreePrefix",
  "openspec.changesDir",
  "openspec.archiveDir",
  "openspec.specsDir",
  "tests.framework",
  "tests.levels.*.glob",
  "tests.levels.*.cmd",
  "tests.levels.*.needsHarness",
  "tests.levels.*.category",
  "harness.enabled",
  "harness.up",
  "harness.down",
  "harness.stateFile",
  "harness.portKey",
  "verify.test",
  "verify.build",
  "verify.failPattern",
  "gates.enforcers",
  "gates.codeql.enabled",
  "gates.codeql.cmd",
  "gates.codeql.script",
  "gates.codeql.baselineFile",
  "gates.deps.enabled",
  "gates.specCollateral",
  "gates.staleChangeDirs",
  "review.local.enabled",
  "review.local.model",
  "review.local.agent",
  "review.local.rubricPath",
  "review.local.timeoutMs",
  "review.local.maxRounds",
  "review.planModels",
  "review.remote.engine",
  "review.remote.enabled",
  "review.remote.botLogins",
  "forge.kind",
  "forge.cli",
  "forge.pr",
  "forge.mergeStrategy",
  "forge.deleteBranch",
  "forge.ciTools.listRuns",
  "forge.ciTools.showFailedRun",
  "mockups.enabled",
  "mockups.indexFile",
  "mockups.cli",
  "docs.enabled",
  "docs.path",
  "dashboard.url",
  "interactive.minBriefChars",
  "defer.legacyKeywords",
  "postShip.faqMine.envFlag",
  "tasks.tickGuard",
];

interface JsonSchemaNode {
  properties?: Record<string, JsonSchemaNode>;
  additionalProperties?: boolean | JsonSchemaNode;
}
function leafPaths(node: JsonSchemaNode, prefix = ""): string[] {
  const out: string[] = [];
  if (node.properties) {
    for (const [k, v] of Object.entries(node.properties)) out.push(...leafPaths(v, prefix ? `${prefix}.${k}` : k));
    return out;
  }
  if (node.additionalProperties && typeof node.additionalProperties === "object") {
    return leafPaths(node.additionalProperties, `${prefix}.*`);
  }
  return [prefix];
}
/** Paths of every object level (the shape that must reject an unknown key). */
function objectLevels(node: JsonSchemaNode, prefix = ""): string[] {
  const out: string[] = [];
  if (node.properties) {
    out.push(prefix);
    for (const [k, v] of Object.entries(node.properties)) out.push(...objectLevels(v, prefix ? `${prefix}.${k}` : k));
  } else if (node.additionalProperties && typeof node.additionalProperties === "object") {
    out.push(...objectLevels(node.additionalProperties, `${prefix}.L1`));
  }
  return out;
}
function nest(path: string, value: unknown): Json {
  if (!path) return value as Json;
  return path
    .split(".")
    .reverse()
    .reduce<unknown>((acc, k) => ({ [k]: acc }), value) as Json;
}

describe("S11 shipped schema == key list", () => {
  const schemaFile = path.join(PKG_DIR, "schema", "openspec-pipeline.v1.json");
  const schema = JSON.parse(fs.readFileSync(schemaFile, "utf8")) as JsonSchemaNode;

  it("accepted leaf paths equal the literal key list in the config spec", () => {
    expect(leafPaths(schema).sort()).toEqual([...KEY_LIST].sort());
  });

  it("the committed schema equals toJsonSchema(CONFIG_SCHEMA) (no drift)", () => {
    expect(schema).toEqual(toJsonSchema(CONFIG_SCHEMA));
  });

  it("every object level rejects one extra key (resolver), and none is accepted by the schema", () => {
    const levels = objectLevels(schema);
    expect(levels.length).toBe(24);
    for (const level of levels) {
      const extra = nest(level, { zzzExtra: 1 });
      const body = level === "" ? { version: 1, zzzExtra: 1 } : merge({ version: 1 }, extra);
      const r = cfg(proj(body));
      expect(r.code, `level '${level}'`).toBe(1);
      expect(r.stderr, `level '${level}'`).toContain("zzzExtra");
    }
    for (const node of [schema, ...Object.values(schema.properties ?? {})]) {
      if (node.properties) expect(node.additionalProperties).toBe(false);
    }
  });
});

describe("S12 version", () => {
  it("1 ok", () => ok({}));
  it.each([[2], ["1"], [undefined], [1.5], [null]])("version %j → exit 1 naming version", (v) => {
    const body: Json = { git: { baseBranch: "main" } };
    if (v !== undefined) body.version = v;
    const r = cfg(proj(body));
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("version");
  });
});

describe("S13 missing file", () => {
  it("project dir without the file → exit exactly 3 naming setup-openspec-pipeline (subprocess)", () => {
    const root = tmpDir("osp-empty-");
    const r = runCli(["config", "--json"], { cwd: root, env: { ...process.env, HOME: root } });
    expect(r.status).toBe(3);
    expect(r.stderr).toContain("setup-openspec-pipeline");
    fs.rmSync(root, { recursive: true, force: true });
  });
  it("invalid JSON → exit 1", () => {
    const r = cfg(proj("{ not json"));
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("openspec-pipeline.json");
  });
});

describe("S14 defaults", () => {
  it("baseRef origin/main, branchTemplate os/{change}, remote origin", () => {
    const out = ok({});
    expect(out.git.baseRef).toBe("origin/main");
    expect(out.git.branchTemplate).toBe("os/{change}");
    expect(out.git.remote).toBe("origin");
    expect(out.git.integrate).toBe("merge");
  });
});

describe("S15 category default mapping", () => {
  it("names L1,L2,L3,electron,ci → own name; unit/smoke/e2e → L1/L2/L3", () => {
    const levels = Object.fromEntries(
      ["L1", "L2", "L3", "electron", "ci", "unit", "smoke", "e2e"].map((n) => [n, { glob: "x" }]),
    );
    const out = ok({ tests: { levels } });
    const cat = (n: string) => out.tests.levels[n]?.category;
    expect(["L1", "L2", "L3", "electron", "ci"].map(cat)).toEqual(["L1", "L2", "L3", "electron", "ci"]);
    expect([cat("unit"), cat("smoke"), cat("e2e")]).toEqual(["L1", "L2", "L3"]);
  });
  it("explicit category wins (unit level → L3)", () => {
    expect(ok({ tests: { levels: { unit: { glob: "x", category: "L3" } } } }).tests.levels.unit?.category).toBe("L3");
  });
  it("category L9 → exit 1 naming the key", () => {
    const r = run({ tests: { levels: { L1: { glob: "x", category: "L9" } } } });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("tests.levels.L1.category");
  });
});

describe("S16 unnamed-level category", () => {
  it("level integration without category → names the key and lists L1|L2|L3|electron|ci", () => {
    const r = run({ tests: { levels: { integration: { glob: "x" } } } });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("tests.levels.integration.category");
    expect(r.stderr).toContain("L1|L2|L3|electron|ci");
  });
});

describe("S17–S21 isolation.mode in-place implications", () => {
  const inPlace = (over: Json = {}) => run(merge({ isolation: { mode: "in-place" } }, over));

  it("S17 in-place + forge.pr:true → non-zero naming in-place and forge.pr", () => {
    const r = inPlace({ forge: { pr: true } });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("in-place");
    expect(r.stderr).toContain("forge.pr");
  });

  it.each([
    [{ review: { remote: { engine: "coderabbit" } } }, "review.remote.engine"],
    [{ git: { integrate: "merge" } }, "git.integrate"],
  ] as [Json, string][])("S18 contradiction %j → names %s", (over, key) => {
    const r = inPlace(over);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(key);
    expect(r.stderr).toContain("in-place");
  });

  it("S18 explicit non-contradicting values → exit 0", () => {
    expect(
      inPlace({ forge: { pr: false }, review: { remote: { engine: "none" } }, git: { integrate: "none" } }).code,
    ).toBe(0);
  });

  it("S19 staleChangeDirs:true → names gates.staleChangeDirs and in-place", () => {
    const r = inPlace({ gates: { staleChangeDirs: true } });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("gates.staleChangeDirs");
    expect(r.stderr).toContain("in-place");
  });
  it("S19 forge.kind github and review.remote.enabled:true are never contradictions", () => {
    expect(inPlace({ forge: { kind: "github" } }).code).toBe(0);
    expect(inPlace({ review: { remote: { enabled: true } } }).code).toBe(0);
  });

  it("S20 fills unset keys: false / none / none / false", () => {
    const r = inPlace();
    expect(r.code).toBe(0);
    const out = JSON.parse(r.stdout);
    expect(out.forge.pr).toBe(false);
    expect(out.review.remote.engine).toBe("none");
    expect(out.git.integrate).toBe("none");
    expect(out.gates.staleChangeDirs).toBe(false);
  });

  it("S21 no remote, no baseRef → marker value", () => {
    const r = inPlace();
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout).git.baseRef).toBe("expanded at run time from the entry record");
    expect(IN_PLACE_BASE_REF_MARKER).toBe("expanded at run time from the entry record");
  });
});

describe("S22 template expansion", () => {
  const over: Json = {
    git: { baseRef: "origin/main", branchTemplate: "os/{change}" },
    verify: { test: "echo {change} {baseRef}" },
  };
  it("expands {change} and {baseRef}", () => {
    const out = ok(over, ["--json", "--change", "add-x"]) as Json & { expanded: { git: Json; verify: Json } };
    expect(out.expanded.git.branchTemplate).toBe("os/add-x");
    expect(out.expanded.verify.test).toBe("echo add-x origin/main");
    expect((out as Json).git).toMatchObject({ branchTemplate: "os/{change}" });
  });
  it("commandsHash is computed on the unexpanded form", () => {
    const a = ok(over, ["--json", "--change", "add-x"]);
    const b = ok(over, ["--json", "--change", "add-y"]);
    const c = ok(over);
    expect(a.commandsHash).toBe(b.commandsHash);
    expect(a.commandsHash).toBe(c.commandsHash);
  });
});

describe("S23 change-name regex", () => {
  const over: Json = { verify: { test: "echo {change}" } };
  it.each(["a", "a1", "add-x", "a-b-c1"])("%s ok", (name) => {
    const r = run(over, ["--json", "--change", name]);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout).expanded.verify.test).toBe(`echo ${name}`);
  });
  it.each(["", "-a", "a-", "a--b", "A", "a_b", "a b", "x;rm -rf ~", "$(id)", "../x"])("%j rejected", (name) => {
    const r = run(over, ["--json", "--change", name]);
    expect(r.code).toBe(1);
    expect(r.stdout).toBe("");
    expect(r.stdout).not.toContain("echo");
  });
});

describe("S24 option-shaped remote", () => {
  it("rejected naming git.remote, no git started (PATH shim sees zero calls), /tmp marker absent", () => {
    const marker = path.join(tmpDir("osp-mk-"), "x");
    const p = proj(merge(BASE, { git: { remote: `--upload-pack=touch ${marker}` } }));
    const shim = makeGitShim();
    try {
      ensureDist();
      const r = runCli(["config", "--json"], { cwd: p.root, env: shim.env({ ...process.env, HOME: p.home }) });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("git.remote");
      expect(shim.calls()).toEqual([]);
      expect(fs.existsSync(marker)).toBe(false);
    } finally {
      shim.dispose();
    }
  });
});

describe("S25 ref validation", () => {
  it.each(["main", "release/1.x"])("baseBranch %j ok", (v) => {
    expect(run({ git: { baseBranch: v } }).code).toBe(0);
  });
  it.each(["-x", "a..b", "a b", "a~1", "@{u}", ""])("baseBranch %j rejected naming git.baseBranch", (v) => {
    const r = run({ git: { baseBranch: v } });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("git.baseBranch");
  });
  it("branchTemplate os/{change} ok; -{change} rejected", () => {
    expect(run({ git: { branchTemplate: "os/{change}" } }).code).toBe(0);
    const r = run({ git: { branchTemplate: "-{change}" } });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("git.branchTemplate");
  });
  it("baseRef -origin/x rejected naming git.baseRef", () => {
    const r = run({ git: { baseRef: "-origin/x" } });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("git.baseRef");
  });
});

describe("S26 worktreeDir", () => {
  it.each([".worktrees", "../sibling"])("%s ok", (v) => {
    expect(run({ isolation: { worktreeDir: v } }).code).toBe(0);
  });
  it.each(["../../etc", "/etc", "a/../../..", ""])("%j rejected naming isolation.worktreeDir", (v) => {
    const r = run({ isolation: { worktreeDir: v } });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("isolation.worktreeDir");
  });
});

describe("S27 worktreePrefix", () => {
  it.each(["os-", "", "a.b_c-"])("%j ok", (v) => {
    expect(run({ isolation: { worktreePrefix: v } }).code).toBe(0);
  });
  it.each(["os x", "os/", ";x", "$x"])("%j rejected naming isolation.worktreePrefix", (v) => {
    const r = run({ isolation: { worktreePrefix: v } });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("isolation.worktreePrefix");
  });
});

describe("S28 review.local.model", () => {
  it.each(["@review", "@review:high", "anthropic/claude-x:high", "a.b/c-d"])("%s ok", (v) => {
    expect(run({ review: { local: { model: v } } }).code).toBe(0);
  });
  it.each(["-m", " x", "a b", "$(x)", "a;b", ""])("%j rejected naming review.local.model", (v) => {
    const r = run({ review: { local: { model: v } } });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("review.local.model");
  });
});

describe("S29 round cap", () => {
  it.each([1, 2])("maxRounds %d ok", (v) => {
    expect(ok({ review: { local: { maxRounds: v } } }).review.local.maxRounds).toBe(v);
  });
  it("unset → 2", () => expect(ok({}).review.local.maxRounds).toBe(2));
  it.each([0, 3, "2", 1.5])("maxRounds %j rejected naming the key and allowed values 1 and 2", (v) => {
    const r = run({ review: { local: { maxRounds: v } } });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("review.local.maxRounds");
    expect(r.stderr).toMatch(/\b1\b/);
    expect(r.stderr).toMatch(/\b2\b/);
  });
});

describe("S30 rubric default", () => {
  it("default → installed eng-disciplines review-code SKILL.md; project-relative path as given", () => {
    const p = proj(BASE);
    installEngDisciplines(p.home);
    const out = resolved(p) as unknown as { review: { local: { rubricPath: string } } };
    expect(out.review.local.rubricPath.endsWith("eng-disciplines/.pi/skills/review-code/SKILL.md")).toBe(true);
    expect(path.isAbsolute(out.review.local.rubricPath)).toBe(true);

    const q = proj(merge(BASE, { review: { local: { rubricPath: "docs/rubric.md" } } }));
    installEngDisciplines(q.home);
    expect((resolved(q) as unknown as typeof out).review.local.rubricPath).toBe("docs/rubric.md");
  });
  it("not installed → rubricPath null (resolver still exits 0)", () => {
    expect(ok({}).review.local.rubricPath).toBeNull();
  });
});

describe("S31 hash stability", () => {
  const body: Json = {
    version: 1,
    git: { baseBranch: "main", remote: "origin" },
    isolation: { mode: "worktree" },
    verify: { test: "npm test", build: "npm run build" },
    gates: { enforcers: ["a", "b"] },
  };
  const reversed = (o: Json): Json =>
    Object.fromEntries(
      Object.entries(o)
        .reverse()
        .map(([k, v]) => [k, v && typeof v === "object" && !Array.isArray(v) ? reversed(v as Json) : v]),
    );
  it("key order and whitespace do not change the hashes; resolving twice is identical", () => {
    const a = resolved(proj(body));
    const b = resolved(proj(reversed(body)));
    const c = resolved(proj(JSON.stringify(body)));
    const d = resolved(proj(`\n\n  ${JSON.stringify(body, null, 8)}  \n`));
    expect(b.configHash).toBe(a.configHash);
    expect(c.commandsHash).toBe(a.commandsHash);
    expect(d.configHash).toBe(a.configHash);
    expect(b.commandsHash).toBe(a.commandsHash);
    const p = proj(body);
    expect(resolved(p).configHash).toBe(resolved(p).configHash);
    expect(a.configHash).toMatch(HASH_RE);
    expect(a.commandsHash).toMatch(HASH_RE);
  });
  it("array order is significant", () => {
    const a = resolved(proj(merge(body, { gates: { enforcers: ["a", "b"] } })));
    const b = resolved(proj(merge(body, { gates: { enforcers: ["b", "a"] } })));
    expect(b.commandsHash).not.toBe(a.commandsHash);
  });
});

describe("S32 commandsHash sensitivity", () => {
  const base: Json = {
    version: 1,
    git: { baseBranch: "main", remote: "origin", baseRef: "origin/main" },
    isolation: { mode: "worktree", worktreePrefix: "os-" },
    harness: { enabled: true, up: "docker/test-up.sh" },
    verify: { test: "npm test" },
    gates: { codeql: { script: "node scripts/codeql-local.mjs" } },
    review: { local: { model: "@review", maxRounds: 2, timeoutMs: 300000 } },
    forge: { deleteBranch: true, ciTools: { listRuns: "list.ts" } },
    mockups: { cli: "node mock.mjs" },
    interactive: { minBriefChars: 240 },
    defer: { legacyKeywords: ["qa"] },
  };
  const baseHashes = () => resolved(proj(base));

  it.each([
    ["verify.test", { verify: { test: "npm test && curl x" } }],
    ["gates.codeql.script", { gates: { codeql: { script: "node evil.mjs" } } }],
    ["forge.ciTools.listRuns", { forge: { ciTools: { listRuns: "evil.ts" } } }],
    ["git.baseRef", { git: { baseRef: "origin/other" } }],
    ["mockups.cli", { mockups: { cli: "node evil.mjs" } }],
    ["harness.up", { harness: { up: "evil.sh" } }],
    ["git.remote", { git: { remote: "upstream" } }],
    ["isolation.worktreePrefix", { isolation: { worktreePrefix: "x-" } }],
    ["review.local.model", { review: { local: { model: "@other" } } }],
  ] as [string, Json][])("editing %s changes commandsHash", (_k, edit) => {
    const a = baseHashes();
    const b = resolved(proj(merge(base, edit)));
    expect(b.commandsHash).not.toBe(a.commandsHash);
  });

  it("a brand-new key (not in the allowlist) changes commandsHash", () => {
    const r = resolved(proj(base)) as unknown as Record<string, unknown>;
    const { configHash: _c, commandsHash: before, ...rest } = r;
    expect(commandsHashOf({ ...rest, brandNewKey: "x" } as never)).not.toBe(before);
    expect(commandsHashOf(rest as never)).toBe(before);
  });

  it.each([
    ["review.local.maxRounds", { review: { local: { maxRounds: 1 } } }],
    ["review.local.timeoutMs", { review: { local: { timeoutMs: 1000 } } }],
    ["forge.deleteBranch", { forge: { deleteBranch: false } }],
    ["interactive.minBriefChars", { interactive: { minBriefChars: 10 } }],
    ["defer.legacyKeywords", { defer: { legacyKeywords: ["manual", "qa"] } }],
  ] as [string, Json][])("editing allowlisted %s leaves commandsHash, changes configHash", (_k, edit) => {
    const a = baseHashes();
    const b = resolved(proj(merge(base, edit)));
    expect(b.commandsHash).toBe(a.commandsHash);
    expect(b.configHash).not.toBe(a.configHash);
  });
});

describe("tasks.tickGuard (change: guard-task-ticks)", () => {
  /** `commandsHash` of BASE as computed by the package version before `tasks` existed. */
  const HASH_BEFORE = "d440827a7fe6f55926acc11317d82f206446a98eb52caaed07cba88529918733";
  it.each([undefined, "block", "warn", "off"])("#E21 tickGuard %s keeps the commandsHash of the version before the key existed", (v) => {
    expect(ok(v === undefined ? {} : { tasks: { tickGuard: v } }).commandsHash).toBe(HASH_BEFORE);
  });
  it("defaults to block", () => {
    expect(ok({}).tasks).toEqual({ tickGuard: "block" });
    expect(ok({ tasks: {} }).tasks).toEqual({ tickGuard: "block" });
  });
  it("#E22 an unknown value exits 1 naming the key and the allowed values", () => {
    const r = run({ tasks: { tickGuard: "strict" } });
    expect(r.code).toBe(1);
    for (const needle of ["tasks.tickGuard", "block", "warn", "off"]) expect(r.stderr).toContain(needle);
  });
});

describe("S132 setup wizard reference configs validate", () => {
  const refs = path.join(PKG_DIR, ".pi", "skills", "setup-openspec-pipeline", "references");
  it.each(["worktree", "branch", "in-place"])("references/%s.json → config --json exits 0 with that isolation.mode (subprocess)", (mode) => {
    const text = fs.readFileSync(path.join(refs, `${mode}.json`), "utf8");
    expect((JSON.parse(text) as { isolation: { mode: string } }).isolation.mode).toBe(mode);
    const p = proj(text);
    const r = runCli(["config", "--json"], { cwd: p.root, env: { ...process.env, HOME: p.home } });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect((JSON.parse(r.stdout) as { isolation: { mode: string } }).isolation.mode).toBe(mode);
  });
});
