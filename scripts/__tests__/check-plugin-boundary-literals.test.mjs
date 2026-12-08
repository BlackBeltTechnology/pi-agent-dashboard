/**
 * Plugin/core boundary gate — plugin-literal, unique-id, strict, debt-base and
 * edge-disposition scenarios over tmp `packages/*` trees (test-plan #E1-#E19,
 * #X2). Fast and trigger-only (not on the slow tier): the selector runs it only
 * when `packages/**` or `scripts/**` change.
 *
 * Fixture: plugins `kb-plugin` (id `kb`), `goal-plugin` (id `goal`),
 * `gmail-plugin` (id `gmail`, package `@x/gmail-plugin`, claim customType
 * `web-search-results`); core `packages/server` with `src/a.ts`.
 *
 * See change: enforce-plugin-boundary-in-ci.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");
const SCRIPT = path.join(REPO_ROOT, "scripts", "check-plugin-boundary.mjs");
const ALLOWLIST = "scripts/plugin-boundary-allowlist.json";
const SCOPE = "@blackbelt-technology";
const A = "packages/server/src/a.ts";
const B = "packages/server/src/b.ts";
const SEED = "seeded by enforce-plugin-boundary-in-ci: move into the plugin or justify keep";

// Tests run concurrently (async spawns keep the file under its 10 s budget, test-plan #P2), so tmp trees
// are removed once at the end, never per test.
const tmpDirs = [];
afterAll(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function write(root, rel, content) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`);
}

/** package.json for `packages/<dir>`; `plugin` = manifest object (or undefined for core). */
function pkgJson(dir, { plugin, deps = {}, devDeps = {}, name } = {}) {
  const json = { name: name ?? `${SCOPE}/pi-dashboard-${dir}`, version: "1.0.0" };
  if (plugin) json["pi-dashboard-plugin"] = { displayName: dir, ...plugin };
  if (Object.keys(deps).length) json.dependencies = deps;
  if (Object.keys(devDeps).length) json.devDependencies = devDeps;
  return json;
}

const KB_PKG = `${SCOPE}/pi-dashboard-kb-plugin`;

function makeTree(extra = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plugin-literals-"));
  tmpDirs.push(root);
  const files = {
    "packages/server/package.json": pkgJson("server"),
    "packages/kb-plugin/package.json": pkgJson("kb-plugin", { plugin: { id: "kb", client: "./src/index.tsx" } }),
    "packages/goal-plugin/package.json": pkgJson("goal-plugin", { plugin: { id: "goal", client: "./src/index.tsx" } }),
    "packages/gmail-plugin/package.json": pkgJson("gmail-plugin", {
      name: "@x/gmail-plugin",
      plugin: {
        id: "gmail",
        server: "./src/s.ts",
        claims: [{ slot: "custom-entry-renderer", customType: "web-search-results", component: "C" }],
      },
    }),
    ...extra,
  };
  for (const [rel, content] of Object.entries(files)) write(root, rel, content);
  return root;
}

/** Gate CLI on a tmp tree → `{ status, out }` (async so concurrent tests overlap). */
function run(root, args = []) {
  return new Promise((resolve) => {
    execFile(process.execPath, [SCRIPT, "--root", root, ...args], { encoding: "utf8" }, (err, stdout, stderr) => {
      resolve({ status: err ? (typeof err.code === "number" ? err.code : 1) : 0, out: `${stdout}${stderr}` });
    });
  });
}

const newLiterals = (out) => [...out.matchAll(/^NEW plugin-literal (\S+):(\d+) "([^"]*)"/gm)].map((m) => `${m[1]}:${m[2]} ${m[3]}`);
const readAllowlist = (root) => JSON.parse(fs.readFileSync(path.join(root, ALLOWLIST), "utf8"));
const lit = (literal, extra = {}) => ({ file: A, literal, count: 1, reason: "r", disposition: "fix", ...extra });
const edge = (from, to, kind, extra = {}) => ({ from, to, kind, reason: "r", disposition: "integration-keep", removedBy: "none", ...extra });
const al = (rows = [], pluginLiteralRows = [], extra = {}) => ({ rows, pluginLiteralRows, ...extra });

describe.concurrent("plugin-literal detection forms", () => {
  it("E1: a bare id is reported NEW with file, line and literal", async () => {
    const r = await run(makeTree({ [A]: 'export const s = "kb";\n' }));
    expect(r.status).toBe(1);
    expect(newLiterals(r.out)).toEqual([`${A}:1 kb`]);
  });

  it("E2: dot, colon, hyphen, underscore and plugin.<id>. namespaces are each reported", async () => {
    const src = 'export const s = ["kb.title", "kb:open", "kb-panel", "kb_x", "plugin.kb.title"];\n';
    const r = await run(makeTree({ [A]: src }));
    expect(r.status).toBe(1);
    expect(newLiterals(r.out)).toEqual([`${A}:1 kb.title`, `${A}:1 kb:open`, `${A}:1 kb-panel`, `${A}:1 kb_x`, `${A}:1 plugin.kb.title`]);
  });

  it("E3: a plugin route anywhere in a literal and template head/middle/tail parts are reported", async () => {
    const src = [
      'export const r1 = "/api/plugins/gmail/accounts/:sub";',
      "export const r2 = (o: string) => `${o}/api/plugins/gmail`;",
      "export const r3 = (p: string, q: string) => `${p}kb.title${q}`;",
      "",
    ].join("\n");
    const r = await run(makeTree({ [A]: src }));
    expect(r.status).toBe(1);
    expect(newLiterals(r.out)).toEqual([`${A}:1 /api/plugins/gmail/accounts/:sub`, `${A}:2 /api/plugins/gmail`, `${A}:3 kb.title`]);
  });

  it("E4: a route needs a path boundary after the id; a longer word is not the id", async () => {
    const src = 'export const s = ["/api/plugins/goal", "/api/plugins/goal/x", "/api/plugins/goal?x=1", "/api/plugins/goalkeeper", "goals-panel"];\n';
    const r = await run(makeTree({ [A]: src }));
    expect(newLiterals(r.out)).toEqual([`${A}:1 /api/plugins/goal`, `${A}:1 /api/plugins/goal/x`, `${A}:1 /api/plugins/goal?x=1`]);
  });

  it("E5: matching is case-sensitive", async () => {
    const r = await run(makeTree({ [A]: 'export const s = ["KB", "Kb.title"];\n' }));
    expect(r.out).not.toContain("plugin-literal");
    expect(r.status).toBe(0);
  });

  it("E6: a claim customType and a plugin package name are reported", async () => {
    const r = await run(makeTree({ [A]: 'export const s = ["web-search-results", "@x/gmail-plugin"];\n' }));
    expect(r.status).toBe(1);
    expect(newLiterals(r.out)).toEqual([`${A}:1 web-search-results`, `${A}:1 @x/gmail-plugin`]);
  });

  it("E7: ids come from manifests — a new plugin is checked with no script change", async () => {
    const r = await run(
      makeTree({
        "packages/zeta-plugin/package.json": pkgJson("zeta-plugin", { plugin: { id: "zeta", client: "./src/i.tsx" } }),
        [A]: 'export const s = "zeta.title";\n',
      }),
    );
    expect(r.status).toBe(1);
    expect(newLiterals(r.out)).toEqual([`${A}:1 zeta.title`]);
  });

  it("E8: comments, core tests, .d.ts files and the generated registry are not checked", async () => {
    const r = await run(
      makeTree({
        [A]: '// "kb"\n/* "kb.title" */\nexport const a = 1;\n',
        "packages/server/src/__tests__/x.test.ts": 'export const s = "kb";\n',
        "packages/server/src/env.d.ts": 'declare const s: "kb";\n',
        "packages/client/package.json": pkgJson("client"),
        "packages/client/src/generated/plugin-registry.tsx": 'export const s = "kb";\n',
      }),
    );
    expect(r.out).not.toContain("plugin-literal");
    expect(r.status).toBe(0);
  });

  it("a template-literal dynamic import of a plugin package is an edge, not a literal (head and tail parts)", async () => {
    const src = "export const load = (s: string) => import(`@x/gmail-plugin${s}`);\nexport const req = (s: string) => require(`kb.${s}.js`);\n";
    const r = await run(makeTree({ [A]: src }));
    expect(r.out).not.toContain("plugin-literal");
  });

  it("module specifiers are edges, not literals: a core import of a plugin package is reported once, as an edge", async () => {
    const r = await run(makeTree({ [A]: `import { k } from "${KB_PKG}";\nexport const x = k;\n` }));
    expect(r.status).toBe(1);
    expect(r.out).toContain(`NEW [prod] ${A} → kb-plugin`);
    expect(r.out).not.toContain("plugin-literal");
  });
});

describe.concurrent("plugin ids are unique (E9)", () => {
  const dup = () =>
    makeTree({
      "packages/a-plugin/package.json": pkgJson("a-plugin", { plugin: { id: "notes", client: "./src/i.tsx" } }),
      "packages/b-plugin/package.json": pkgJson("b-plugin", { plugin: { id: "notes", client: "./src/i.tsx" } }),
    });

  it.each([[[]], [["--write-baseline"]], [["--strict"]]])("args %j: exits 1 naming both packages and the id", async (args) => {
    const root = dup();
    const r = await run(root, args);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/DUPLICATE-ID .*"notes".*packages\/a-plugin.*packages\/b-plugin/);
    expect(fs.existsSync(path.join(root, ALLOWLIST))).toBe(false);
  });

  it("distinct ids report no id violation", async () => {
    const r = await run(makeTree());
    expect(r.out).not.toContain("DUPLICATE-ID");
    expect(r.status).toBe(0);
  });
});

describe.concurrent("plugin-literal allowlist ratchets with a count (E10, E11)", () => {
  it.each([
    [0, 1, /STALE plugin-literal row packages\/server\/src\/a\.ts "kb"/],
    [1, 0, null],
    [2, 1, /NEW plugin-literal packages\/server\/src\/a\.ts:\d+ "kb"/],
  ])("%i occurrence(s) against a count-1 row → exit %i", async (n, status, pattern) => {
    const src = `${Array.from({ length: n }, (_, i) => `export const s${i} = "kb";`).join("\n")}\nexport const z = 0;\n`;
    const r = await run(makeTree({ [A]: src, [ALLOWLIST]: al([], [lit("kb")]) }));
    expect(r.status, r.out).toBe(status);
    if (pattern) expect(r.out).toMatch(pattern);
  });

  it.each([
    ["empty reason", { reason: "" }],
    ["placeholder reason", { reason: "TODO" }],
    ["missing count", { count: undefined }],
    ["unknown disposition", { disposition: "maybe" }],
  ])("%s → script error (exit 2) naming the row", async (_label, patch) => {
    const r = await run(makeTree({ [A]: 'export const s = "kb";\n', [ALLOWLIST]: al([], [lit("kb", patch)]) }));
    expect(r.status).toBe(2);
    expect(r.out).toContain(`${A} "kb"`);
  });

  it.each([
    ["count 1 then count 2", [lit("kb"), lit("kb", { count: 2 })]],
    ["count 2 then count 1", [lit("kb", { count: 2 }), lit("kb")]],
  ])("a duplicate (file, literal) row is a script error in either order (%s)", async (_label, rows) => {
    const r = await run(makeTree({ [A]: 'export const s = ["kb", "kb"];\n', [ALLOWLIST]: al([], rows) }));
    expect(r.status).toBe(2);
    expect(r.out).toMatch(/duplicate.*packages\/server\/src\/a\.ts "kb"/);
  });

  it("a single row with count 2 covering two occurrences stays valid", async () => {
    const r = await run(makeTree({ [A]: 'export const s = ["kb", "kb"];\n', [ALLOWLIST]: al([], [lit("kb", { count: 2 })]) }));
    expect(r.status, r.out).toBe(0);
  });
});

describe.concurrent("--write-baseline seeds plugin-literal debt (E12, E13)", () => {
  it("E12: a new hit is seeded as fix with its count and the seed reason; a keep row keeps its annotations", async () => {
    const root = makeTree({
      [A]: 'export const s = ["kb", "kb", "goal"];\n',
      [ALLOWLIST]: al([], [lit("goal", { reason: "catalog", disposition: "keep" })]),
    });
    expect((await run(root, ["--write-baseline"])).status).toBe(0);
    const rows = readAllowlist(root).pluginLiteralRows;
    expect(rows).toEqual([
      { file: A, literal: "goal", count: 1, reason: "catalog", disposition: "keep" },
      { file: A, literal: "kb", count: 2, reason: SEED, disposition: "fix" },
    ]);
    expect((await run(root)).status).toBe(0);
  });

  it("E13: a tree with no hits still writes the pluginLiteralRows key", async () => {
    const root = makeTree({ [A]: "export const a = 1;\n" });
    expect((await run(root, ["--write-baseline"])).status).toBe(0);
    expect(fs.readFileSync(path.join(root, ALLOWLIST), "utf8")).toContain('"pluginLiteralRows": []');
  });
});

describe.concurrent("edge-row dispositions (E16, E17)", () => {
  const T = "packages/server/src/__tests__/k.test.ts";
  const P = "packages/server/package.json";
  const imp = `import "${KB_PKG}";\n`;
  it.each([
    ["a test edge", { [T]: imp }, edge(T, "kb-plugin", "test"), 0],
    ["a devDependencies pkg edge", { [P]: pkgJson("server", { devDeps: { [KB_PKG]: "^1" } }) }, edge(P, "kb-plugin", "pkg"), 0],
    ["a prod edge", { [A]: imp }, edge(A, "kb-plugin", "prod"), 1],
    [
      "a css edge",
      { "packages/server/src/s.css": '@source "../../kb-plugin/src";\n' },
      edge("packages/server/src/s.css", "kb-plugin", "css"),
      1,
    ],
    ["a dependencies pkg edge", { [P]: pkgJson("server", { deps: { [KB_PKG]: "^1" } }) }, edge(P, "kb-plugin", "pkg"), 1],
    [
      "a plugin in both dependencies and devDependencies",
      { [P]: pkgJson("server", { deps: { [KB_PKG]: "^1" }, devDeps: { [KB_PKG]: "^1" } }) },
      edge(P, "kb-plugin", "pkg"),
      1,
    ],
  ])("integration-keep on %s → exit %i", async (_label, files, row, status) => {
    const r = await run(makeTree({ ...files, [ALLOWLIST]: al([row]) }));
    expect(r.status, r.out).toBe(status);
    if (status) expect(r.out).toMatch(new RegExp(`INVALID-KEEP .*${row.from.replace(/[.]/g, "\\.")} → kb-plugin`));
  });

  it("E17: an edge disposition other than integration-keep / fix is a script error naming the row", async () => {
    const r = await run(makeTree({ [A]: imp, [ALLOWLIST]: al([edge(A, "kb-plugin", "prod", { disposition: "keep" })]) }));
    expect(r.status).toBe(2);
    expect(r.out).toContain(`${A} → kb-plugin`);
  });
});

describe.concurrent("--strict fails on remaining fix debt (E14, E15)", () => {
  const T = "packages/server/src/__tests__/k.test.ts";

  it("E14: only the matching fix row is listed; keep and integration-keep pass", async () => {
    const root = makeTree({
      [A]: 'export const s = ["kb", "goal"];\n',
      [T]: `import "${KB_PKG}";\n`,
      [ALLOWLIST]: al([edge(T, "kb-plugin", "test")], [lit("goal", { disposition: "keep" }), lit("kb")]),
    });
    expect((await run(root)).status).toBe(0);
    const r = await run(root, ["--strict"]);
    expect(r.status).toBe(1);
    const debt = r.out.split("\n").filter((l) => l.startsWith("DEBT "));
    expect(debt).toHaveLength(1);
    expect(debt[0]).toContain(`${A} "kb"`);
  });

  it("E15: a fix edge row is remaining debt in strict mode only", async () => {
    const root = makeTree({ [A]: `import "${KB_PKG}";\n`, [ALLOWLIST]: al([edge(A, "kb-plugin", "prod", { disposition: "fix" })]) });
    expect((await run(root)).status).toBe(0);
    const r = await run(root, ["--strict"]);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/DEBT edge \[prod\] packages\/server\/src\/a\.ts → kb-plugin/);
  });
});

describe.concurrent("--debt-base: allowlist debt only shrinks (E18, E19, X2)", () => {
  const T = "packages/server/src/__tests__/k.test.ts";
  const C = "packages/server/src/c.ts";
  const baseRows = al([], [lit("browser"), lit("kb")]);
  const baseTree = { [A]: 'export const s = ["browser", "kb"];\n' };

  /** Head tree + allowlist, gate run with `--debt-base <base>`. */
  async function debtRun(head, headAllowlist, base = baseRows) {
    const root = makeTree({
      "packages/browser-plugin/package.json": pkgJson("browser-plugin", { plugin: { id: "browser", client: "./src/i.tsx" } }),
      ...head,
      [ALLOWLIST]: headAllowlist,
      "base.json": base,
    });
    return await run(root, ["--debt-base", path.join(root, "base.json")]);
  }
  const debt = (out) => out.split("\n").filter((l) => l.startsWith("DEBT-GROWTH"));

  it("the unchanged head passes", async () => {
    const r = await debtRun(baseTree, baseRows);
    expect(r.status, r.out).toBe(0);
  });

  it.each([
    ["(a) a new fix row in another file", { ...baseTree, [B]: 'export const k = "kb";\n' }, al([], [lit("browser"), lit("kb"), lit("kb", { file: B })]), `${B} "kb"`],
    ["(b) a grown fix count", { [A]: 'export const s = ["browser", "kb", "kb"];\n' }, al([], [lit("browser"), lit("kb", { count: 2 })]), `${A} "kb"`],
    [
      "(c) debt traded between files",
      { [A]: 'export const s = ["kb"];\n', [B]: 'export const b = "browser";\n' },
      al([], [lit("kb"), lit("browser", { file: B })]),
      `${B} "browser"`,
    ],
    [
      "(d) a renamed debt-bearing file",
      { [C]: 'export const s = ["browser", "kb"];\n' },
      al([], [lit("browser", { file: C }), lit("kb", { file: C })]),
      `${C} "browser"`,
    ],
    [
      "(e) a new fix edge row",
      { ...baseTree, [B]: `import "${KB_PKG}";\n` },
      al([edge(B, "kb-plugin", "prod", { disposition: "fix" })], [lit("browser"), lit("kb")]),
      `${B} → kb-plugin`,
    ],
  ])("%s fails naming the row", async (_label, head, headAl, named) => {
    const r = await debtRun(head, headAl);
    expect(r.status, r.out).toBe(1);
    expect(debt(r.out).join("\n")).toContain(named);
  });

  it.each([
    ["(f) a new keep row", { ...baseTree, [B]: 'export const k = "kb";\n' }, al([], [lit("browser"), lit("kb"), lit("kb", { file: B, disposition: "keep" })])],
    ["(g) a new valid integration-keep test edge", { ...baseTree, [T]: `import "${KB_PKG}";\n` }, al([edge(T, "kb-plugin", "test")], [lit("browser"), lit("kb")])],
    ["(h) a row deleted with its literal", { [A]: 'export const s = ["browser"];\n' }, al([], [lit("browser")])],
    [
      "(i) a new flow literalRows row",
      { ...baseTree, "packages/server/src/f.ts": 'export const f = "pi-flows";\n' },
      al([], [lit("browser"), lit("kb")], { literalRows: [{ file: "packages/server/src/f.ts", literal: "pi-flows", reason: "catalog" }] }),
    ],
    ["(j) a fix row flipped to keep", baseTree, al([], [lit("browser"), lit("kb", { disposition: "keep" })])],
  ])("%s reports no debt violation", async (_label, head, headAl) => {
    const r = await debtRun(head, headAl);
    expect(debt(r.out), r.out).toEqual([]);
    expect(r.status, r.out).toBe(0);
  });

  it("E19: a base without pluginLiteralRows skips the literal comparison; the edge comparison still runs", async () => {
    const base = { rows: [], literalRows: [] };
    const head = { [A]: 'export const s = ["browser", "kb", "goal"];\n' };
    const seeded = [lit("browser"), lit("goal"), lit("kb")];
    const withEdge = await debtRun({ ...head, [B]: `import "${KB_PKG}";\n` }, al([edge(B, "kb-plugin", "prod", { disposition: "fix" })], seeded), base);
    expect(withEdge.status).toBe(1);
    expect(debt(withEdge.out)).toHaveLength(1);
    expect(debt(withEdge.out)[0]).toContain(`${B} → kb-plugin`);
    const without = await debtRun(head, al([], seeded), base);
    expect(without.status, without.out).toBe(0);
  });

  it.each([
    ["a missing file", null],
    ["malformed JSON", "{"],
  ])("X2: %s → script error naming the file", async (_label, body) => {
    const root = makeTree();
    const file = path.join(root, "base.json");
    if (body !== null) fs.writeFileSync(file, body);
    const r = await run(root, ["--debt-base", file]);
    expect(r.status).toBe(2);
    expect(r.out).toContain(file);
  });
});
