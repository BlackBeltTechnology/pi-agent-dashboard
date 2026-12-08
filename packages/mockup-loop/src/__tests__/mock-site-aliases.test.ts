/**
 * L1 — derived aliases of the mock site (generic imports, no project-specific names): TypeScript `paths`,
 * workspace subpath fallback, workspace discovery, other plugins' entries kept.
 * See change: redesign-settings-ux-and-onboarding (test-plan E15-E20; design B8).
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { discoverWorkspaces, tsPathAliases, workspaceFallback } from "../mock-site/aliases.mjs";
import { mockSite } from "../mock-site/plugin.mjs";

let root: string;
const w = (rel: string, body = "export {};\n") => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
  return p;
};
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ms-alias-"))); vi.spyOn(console, "log").mockImplementation(() => {}); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); vi.restoreAllMocks(); });

type Entry = { find: string | RegExp; replacement: string; customResolver?: unknown };
const matches = (e: Entry, key: string) => (typeof e.find === "string" ? key === e.find || key.startsWith(`${e.find}/`) : e.find.test(key));
/** First-match target of `key` in a final alias list. */
const target = (alias: Entry[], key: string) => alias.find((e) => matches(e, key))?.replacement;
const finalAlias = async (opts: Record<string, unknown>, cfg: { resolve?: { alias?: unknown } }) => {
  const plugin = mockSite({ projectRoot: root, ...opts });
  const hook = plugin.config as { order?: string; handler: (c: unknown, e: unknown) => Promise<unknown> };
  expect(hook.order).toBe("post");
  await hook.handler(cfg, { command: "serve", mode: "development" });
  return (cfg.resolve as { alias: Entry[] }).alias;
};

describe("derived aliases", () => {
  it("E15: one key as options alias, app alias and TS path → options target; app alias vs TS path → app target", async () => {
    w("tsconfig.json", JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@k": ["ts-k.ts"], "@a": ["ts-a.ts"], "@t": ["ts-t.ts"] } } }));
    w("ts-k.ts"); w("ts-a.ts"); w("ts-t.ts");
    const alias = await finalAlias({ aliases: { "@k": "/options-k" } }, { resolve: { alias: [{ find: "@k", replacement: "/app-k" }, { find: "@a", replacement: "/app-a" }] } });
    expect(target(alias, "@k")).toBe("/options-k");
    expect(target(alias, "@a")).toBe("/app-a");
    expect(target(alias, "@t")).toBe(path.join(root, "ts-t.ts"));
  });

  it("E16: tsconfig paths via references, JSONC: '@ui/*' prefix alias, '@x' exact → existing target, no '*' alias", async () => {
    w("tsconfig.json", `{ "files": [], /* solution */ "references": [{ "path": "./tsconfig.app.json" }], }`);
    w("tsconfig.app.json", `{
      // app
      "compilerOptions": { "paths": { "@ui/*": ["src/ui/*"], "*": ["./src/*"], "@x": ["missing", "lib/x.ts"], }, "baseUrl": "." },
    }`);
    w("src/ui/Button.tsx"); w("lib/x.ts"); w("src/other.ts");
    const found = tsPathAliases(root);
    expect(found.map((e) => (typeof e.find === "string" ? e.find : e.find.source)).sort()).toEqual(["@x", "^@ui\\/"].sort());
    const ui = found.find((e) => e.find instanceof RegExp)!;
    expect(ui.replacement).toBe(`${path.join(root, "src/ui")}/`);
    expect(found.find((e) => e.find === "@x")!.replacement).toBe(path.join(root, "lib/x.ts"));
  });

  it("E17: paths from an extended config without baseUrl resolve against the config that declares them", () => {
    w("cfg/base.json", JSON.stringify({ compilerOptions: { paths: { "@a/*": ["a/*"] } } }));
    w("tsconfig.json", JSON.stringify({ extends: "./cfg/base.json" }));
    w("cfg/a/x.ts");
    const [a] = tsPathAliases(root);
    expect(a.replacement).toBe(`${path.join(root, "cfg/a")}/`);
  });

  it("E18: workspace subpath fallback: found only when the file exists; bare name, '<name>-x' and exports untouched", async () => {
    w("pnpm-workspace.yaml", "packages:\n  - packages/*\n");
    w("packages/widgets/package.json", JSON.stringify({ name: "@acme/widgets", exports: { ".": "./src/index.ts", "./types.js": "./src/types.ts" } }));
    w("packages/widgets/src/Card.tsx"); w("packages/widgets/src/types.ts"); w("packages/widgets/src/index.ts");
    w("packages/widgets-x/package.json", JSON.stringify({ name: "@acme/widgets-x" }));
    const plugin = mockSite({ projectRoot: root });
    const normal = vi.fn(async (id: string) => (id === "@acme/widgets/types.js" ? { id: path.join(root, "packages/widgets/src/types.ts") } : null));
    const ctx = { resolve: normal };
    const res = (id: string) => (plugin.resolveId as (this: unknown, id: string, imp?: string) => Promise<unknown>).call(ctx, id, path.join(root, "mockups/x.tsx"));
    expect(await res("@acme/widgets/types.js")).toEqual(null); // exports resolve it: not rewritten
    expect(await res("@acme/widgets/src/Card")).toBe(path.join(root, "packages/widgets/src/Card.tsx"));
    normal.mockClear();
    expect(await res("@acme/widgets")).toBe(null);
    expect(normal).not.toHaveBeenCalled(); // the bare name never reaches the fallback
    expect(await res("@acme/widgets-x/a")).toBe(null); // another package: its own (missing) file, not widgets'
    expect(workspaceFallback(discoverWorkspaces(root), "@acme/widgets-y/a")).toBe(null);
    expect(workspaceFallback(discoverWorkspaces(root), "@acme/widgets/src/Card")).toBe(path.join(root, "packages/widgets/src/Card.tsx"));
  });

  it("E19: workspaces from pnpm-workspace.yaml (with a negation) and package.json workspaces ('dir/**')", () => {
    w("pnpm-workspace.yaml", `packages:\n  - "packages/*"\n  - '!packages/skip'\n`);
    for (const n of ["a", "b", "skip"]) w(`packages/${n}/package.json`, JSON.stringify({ name: n }));
    w("package.json", JSON.stringify({ workspaces: { packages: ["apps/**"] } }));
    w("apps/web/package.json", JSON.stringify({ name: "web" }));
    w("apps/deep/nested/package.json", JSON.stringify({ name: "nested" }));
    w("apps/web/node_modules/pkg/package.json", JSON.stringify({ name: "ignored" }));
    expect(discoverWorkspaces(root).map((p) => p.name).sort()).toEqual(["a", "b", "nested", "web"]);
  });

  it("E20: another plugin's alias entry (customResolver) survives, unchanged, after the options aliases", async () => {
    const customResolver = () => null;
    const other = { find: "@p", replacement: "/p", customResolver };
    const alias = await finalAlias({ aliases: { "@o": "/o" } }, { resolve: { alias: [other] } });
    expect(alias).toContain(other);
    expect(alias.indexOf(other)).toBeGreaterThan(alias.findIndex((e) => e.find === "@o"));
    expect((alias[alias.indexOf(other)] as Entry).customResolver).toBe(customResolver);
  });
});
