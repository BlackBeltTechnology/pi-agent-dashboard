/**
 * Plugin/core boundary gate — role-vocabulary check (test-plan #A12). Tmp-tree scenarios drive the
 * real CLI with `--root`: an allowlist with the four D6 role keep rows passes; planting (a) a core
 * import of the roles plugin, (b) a role WS verb literal in core, or (c) a fifth role-vocab keep row
 * fails naming the planted file; (d) deleting an unrelated non-role keep row leaves the role-vocab
 * verdict unchanged (only that row's own check reports). A real-tree test pins the four rows.
 *
 * See change: extract-roles-from-core (D6, testing strategy 6).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");
const SCRIPT = path.join(REPO_ROOT, "scripts", "check-plugin-boundary.mjs");
const ALLOWLIST = "scripts/plugin-boundary-allowlist.json";
const ROLES = "@blackbelt-technology/pi-dashboard-roles-plugin";

const tmpDirs = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function write(root, rel, content) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`);
}

const pkg = (dir, manifest) => ({
  name: `@blackbelt-technology/pi-dashboard-${dir}`,
  version: "1.0.0",
  ...(manifest ? { "pi-dashboard-plugin": manifest } : {}),
});

const keep = (file, literal, reason = "r") => ({ file, literal, count: 1, reason, disposition: "keep" });

/** The four D6 role-vocabulary keep rows. */
const ROLE_KEEPS = [
  keep("packages/shared/src/home-bridge.ts", "roles"),
  keep("packages/shared/src/rest-api.ts", "unresolved-role"),
  keep("packages/shared/src/route-tiers.ts", "/api/roles"),
  keep("packages/shared/src/route-tiers.ts", "/api/roles/used-by"),
];
/** Plugin-literal keep rows: the Home field (also names plugin "roles") + an unrelated non-role keep. */
const PLUGIN_KEEPS = [keep("packages/shared/src/home-bridge.ts", "roles"), keep("packages/shared/src/protocol.ts", "roles:")];

/** A tree shaped like the real core after the extraction, holding exactly the four kept literals. */
function makeTree({ files = {}, allowlist = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "plugin-boundary-roles-"));
  tmpDirs.push(root);
  const base = {
    "packages/shared/package.json": pkg("shared"),
    "packages/server/package.json": pkg("server"),
    "packages/client/package.json": pkg("client"),
    "packages/roles-plugin/package.json": pkg("roles-plugin", { id: "roles", displayName: "Roles", server: "./src/server/index.ts" }),
    "packages/shared/src/home-bridge.ts": 'export const HOME_STATUS_FIELDS = ["sessions", "roles"] as const;\n',
    "packages/shared/src/rest-api.ts": 'export const PI_MIRROR_SKIP_UNRESOLVED_ALIAS = "unresolved-role";\n',
    "packages/shared/src/route-tiers.ts":
      'export const T = [\n  { method: "GET", path: "/api/roles", tier: "observe" },\n  { method: "GET", path: "/api/roles/used-by", tier: "observe" },\n];\n',
    "packages/shared/src/protocol.ts": 'export const RESERVED_EVENT_PREFIXES = ["roles:", "role:", "model:"] as const;\n',
    [ALLOWLIST]: { rows: [], pluginLiteralRows: PLUGIN_KEEPS, roleVocabRows: ROLE_KEEPS, ...allowlist },
    ...files,
  };
  for (const [rel, content] of Object.entries(base)) write(root, rel, content);
  return root;
}

function run(root) {
  const res = spawnSync(process.execPath, [SCRIPT, "--root", root], { encoding: "utf8" });
  return { status: res.status, out: `${res.stdout}${res.stderr}` };
}

const roleLines = (out) => out.split("\n").filter((l) => /ROLE-VOCAB|role-vocab/.test(l));

describe("role-vocabulary gate (A12)", () => {
  it("clean tree with exactly the four D6 keep rows passes", () => {
    const r = run(makeTree());
    expect(r.out).toContain("plugin boundary: OK");
    expect(r.status).toBe(0);
  });

  it("(a) a core import of the roles plugin fails naming the planted file", () => {
    const r = run(makeTree({ files: { "packages/server/src/x.ts": `import { lookup } from "${ROLES}";\nexport { lookup };\n` } }));
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("packages/server/src/x.ts");
  });

  it("(b) a role WS verb literal in core fails naming the planted file", () => {
    const file = "packages/shared/src/ws-message-tiers.ts";
    const r = run(makeTree({ files: { [file]: 'export const TIERS = { role_set: "operate", ping: "observe" } as const;\nexport const t = "role_set";\n' } }));
    expect(r.status).not.toBe(0);
    expect(r.out).toContain(`ROLE-VOCAB ${file}:2 "role_set"`);
  });

  it("(c) a fifth role-vocab keep row fails naming the planted file, even when it matches a literal", () => {
    const file = "packages/client/src/roles-feed.ts";
    const r = run(
      makeTree({
        files: { [file]: 'export const VERB = "request_roles";\n' },
        allowlist: { roleVocabRows: [...ROLE_KEEPS, keep(file, "request_roles")] },
      }),
    );
    expect(r.status).not.toBe(0);
    expect(r.out).toMatch(/ROLE-VOCAB-KEEP 5 keep rows > 4/);
    expect(r.out).toContain(file);
  });

  it("(d) deleting an unrelated non-role keep row leaves the role-vocab verdict unchanged", () => {
    const clean = run(makeTree());
    const r = run(makeTree({ allowlist: { pluginLiteralRows: [PLUGIN_KEEPS[0]] } }));
    expect(roleLines(r.out)).toEqual(roleLines(clean.out));
    expect(roleLines(r.out)).toEqual([]);
    // Only the deleted row's own check reports; the "exactly four" rule never counts it.
    expect(r.out).toContain('NEW plugin-literal packages/shared/src/protocol.ts:1 "roles:"');
  });

  it.each([
    ["role identifier", "packages/server/src/a.ts", "export const lookupRole = 1;\n", "lookupRole"],
    ["role-name list", "packages/extension/src/b.ts", "declare const DEFAULT_ROLE_NAMES: string[];\nexport const n = DEFAULT_ROLE_NAMES;\n", "DEFAULT_ROLE_NAMES"],
    ["providers.json role key path", "packages/server/src/c.ts", 'export const p = "~/.pi/agent/providers.json#roles";\n', "~/.pi/agent/providers.json#roles"],
    ["role ref in code", "packages/extension/src/d.ts", 'export const refs = ["@naming", "@fast:low"];\n', "@naming"],
    ["role event channel", "packages/extension/src/e.ts", 'export const ch = "role:resolve-model";\n', "role:resolve-model"],
    ["providers.json role key", "packages/server/src/f.ts", 'export const k = "rolePresets";\n', "rolePresets"],
  ])("%s in core fails", (_label, rel, src, literal) => {
    const r = run(makeTree({ files: { [rel]: src } }));
    expect(r.status).toBe(1);
    expect(r.out).toContain(`ROLE-VOCAB ${rel}:`);
    expect(r.out).toContain(JSON.stringify(literal));
  });

  it.each([
    ["user copy naming a role", "packages/client/src/a.tsx", 'export const s = "Summaries need the @fast model role.";\n'],
    ["bare namespace guard", "packages/shared/src/b.ts", 'export const p = ["role:", "model:"];\n'],
    ["plugin REST route", "packages/client/src/c.ts", 'export const u = "/api/plugins/roles/batch";\n'],
    ["core test file", "packages/server/src/__tests__/x.test.ts", 'export const v = "role_set";\n'],
    ["roles plugin source", "packages/roles-plugin/src/server/x.ts", 'export const v = ["role_set", "@fast"];\n'],
    ["non-role words", "packages/shared/src/d.ts", 'export const w = ["roleName", "@fastest", "controller_set"];\n'],
  ])("%s passes", (_label, rel, src) => {
    const r = run(makeTree({ files: { [rel]: src } }));
    expect(roleLines(r.out)).toEqual([]);
  });

  it("a keep row whose literal is gone is STALE", () => {
    const r = run(makeTree({ files: { "packages/shared/src/rest-api.ts": "export const x = 1;\n" } }));
    expect(r.status).toBe(1);
    expect(r.out).toContain('STALE role-vocab row packages/shared/src/rest-api.ts "unresolved-role"');
  });
});

describe("role-vocabulary keep rows — real tree", () => {
  it("are exactly the four D6 literals, all keep", () => {
    const rows = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, ALLOWLIST), "utf8")).roleVocabRows;
    expect(rows.map((r) => [r.file, r.literal, r.count, r.disposition])).toEqual(ROLE_KEEPS.map((r) => [r.file, r.literal, 1, "keep"]));
  });
});
