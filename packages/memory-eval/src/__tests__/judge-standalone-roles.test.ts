/**
 * test-plan #B17 (task 4.19): memory-eval resolves its judge role with its OWN
 * reader (design D11) — no dashboard server, no roles plugin. The default
 * `@review` → the FP role's model; an unknown role fails before any call,
 * naming the ref and the providers file; and the boundary gate rejects a
 * planted memory-eval → roles-plugin production import.
 * See change: extract-roles-from-core.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { judgeEnv } from "./helpers/judge-env.js";

const EXPECTED_ARGV = (ref: string) => ["-p", "--no-session", "--no-extensions", "--no-skills", "--no-context-files", "--no-tools", "--model", ref];
const tmp: string[] = [];
afterEach(() => {
  for (const d of tmp.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("judge role resolution without a dashboard (B17)", () => {
  it("default @review → the providers file role; @missing fails before any call", async () => {
    const env = judgeEnv();
    writeFileSync(env.paths.providersFile, JSON.stringify({ roles: { review: "anthropic/claude-x" } }));
    await env.run();
    expect(await env.judge()).toBe(0);
    expect(env.calls()[0]?.argv).toEqual(EXPECTED_ARGV("anthropic/claude-x"));

    const before = env.calls().length;
    expect(await env.judge(["--judge", "@missing"])).not.toBe(0);
    const err = env.stderr.join("");
    expect(err).toContain("@missing");
    expect(err).toContain(env.paths.providersFile);
    expect(env.calls()).toHaveLength(before);
  });

  it("the boundary gate fails on a planted memory-eval → roles-plugin import", () => {
    const root = mkdtempSync(join(tmpdir(), "memeval-boundary-"));
    tmp.push(root);
    const scope = "@blackbelt-technology";
    const files: Record<string, string> = {
      "packages/shared/package.json": JSON.stringify({ name: `${scope}/pi-dashboard-shared`, version: "1.0.0" }),
      "packages/memory-eval/package.json": JSON.stringify({ name: `${scope}/pi-dashboard-memory-eval`, version: "1.0.0" }),
      "packages/roles-plugin/package.json": JSON.stringify({
        name: `${scope}/pi-dashboard-roles-plugin`,
        version: "1.0.0",
        "pi-dashboard-plugin": { id: "roles-plugin", displayName: "roles", client: "./src/index.tsx" },
      }),
      "packages/memory-eval/src/judge.ts": `import { expandRoleAlias } from "${scope}/pi-dashboard-roles-plugin/src/shared/alias-resolver.js";\nexport const x = expandRoleAlias;\n`,
    };
    for (const [rel, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, rel)), { recursive: true });
      writeFileSync(join(root, rel), content);
    }
    const script = resolve(import.meta.dirname, "..", "..", "..", "..", "scripts", "check-plugin-boundary.mjs");
    const res = spawnSync(process.execPath, [script, "--root", root, "--no-allowlist"], { encoding: "utf8" });
    expect(res.status).not.toBe(0);
    expect(`${res.stdout}${res.stderr}`).toMatch(/NEW \[prod\] packages\/memory-eval\/src\/judge\.ts → roles-plugin/);
  });
});
