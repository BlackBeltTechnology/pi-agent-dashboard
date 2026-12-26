/**
 * When the vitest configs write reports, retry, and which console reporter they use
 * (change: prevent-flaky-tests, test-plan E8).
 *
 * Vitest reads the environment once, at import, so every combination is resolved in a process of its own.
 */
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { script, tempDir } from "./helpers/test-runs.mjs";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const RESOLVE = `
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
const root = ${JSON.stringify(ROOT)};
const { resolveConfig } = await import(pathToFileURL(createRequire(root + "/package.json").resolve("vitest/node")).href);
const read = async (dir, config) => {
  const { vitestConfig: c } = await resolveConfig({ root: dir, config });
  return { console: c.reporters[0][0], names: c.reporters.map((r) => r[0]), json: c.outputFile?.json, retry: c.retry ?? 0 };
};
console.log(JSON.stringify({
  own: await read(process.cwd(), false),
  main: await read(root, root + "/vitest.config.ts"),
  realProcess: await read(root + "/packages/server", root + "/packages/server/vitest.real-process.config.ts"),
}));
`;

async function resolved(extra) {
  const dir = tempDir();
  // Nothing inherited: PATH alone can mark an agent session.
  const env = { PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: dir, ...extra };
  const { stdout } = await promisify(execFile)(process.execPath, [script(dir, "resolve.mjs", RESOLVE)], { cwd: dir, env });
  return JSON.parse(stdout.trim().split("\n").at(-1));
}

const cases = [];
for (const CI of [undefined, "true"]) {
  for (const PI_TEST_REPORT of [undefined, "1"]) for (const AI_AGENT of [undefined, "some-agent"]) cases.push({ CI, PI_TEST_REPORT, AI_AGENT });
}

describe("E8: report switch of both vitest configs", () => {
  it.each(cases)("%o", async (env) => {
    const { own, main, realProcess } = await resolved(Object.fromEntries(Object.entries(env).filter(([, v]) => v)));
    const report = Boolean(env.CI || env.PI_TEST_REPORT);
    expect(main.json).toBe(report ? path.join(ROOT, "test-results", "vitest.json") : undefined);
    expect(realProcess.json).toBe(report ? path.join(ROOT, "test-results", "vitest-real-process.json") : undefined);
    for (const config of [main, realProcess]) {
      expect(config.names.includes("json")).toBe(report);
      expect(config.names.some((n) => n.endsWith("vitest-outside-errors.mjs"))).toBe(report);
    }
    expect([main.retry, realProcess.retry]).toEqual([0, env.CI ? 1 : 0]);
    if (!env.CI) {
      expect(own.console).toBe(env.AI_AGENT ? "agent" : "default");
      expect([main.console, realProcess.console]).toEqual([own.console, own.console]);
    }
  });

  it("PI_TEST_REPORT_DIR moves every report", async () => {
    const { main, realProcess } = await resolved({ PI_TEST_REPORT: "1", PI_TEST_REPORT_DIR: "test-results/rerun" });
    expect(main.json).toBe(path.join(ROOT, "test-results", "rerun", "vitest.json"));
    expect(realProcess.json).toBe(path.join(ROOT, "test-results", "rerun", "vitest-real-process.json"));
  });
});
