/**
 * `scripts/boot-check.mjs` fails, and says why, on builds that are broken in the ways a real build can break.
 * The good case is the `ci.yml` step itself, on the real build. The browser cases skip without Chromium (the release
 * job runs this suite with no browser); the missing-browser case never skips.
 *
 * See change: upgrade-build-toolchain (design D3, test-plan #X1).
 */
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HOST_IMPORT_MAP_IMPORTS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/host-import-map.js";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../scripts/boot-check.mjs");
const SHELL = '<div data-testid="header-app-bar">Dashboard</div>';

// `npm test` runs with a throwaway HOME, where Playwright finds no browser: point it at the account's real cache.
// Playwright reads the variable when it loads, hence the late import.
const CACHES: Partial<Record<NodeJS.Platform, string>> = { darwin: "Library/Caches", win32: "AppData/Local" };
process.env.PLAYWRIGHT_BROWSERS_PATH ??= path.join(os.userInfo().homedir, CACHES[process.platform] ?? ".cache", "ms-playwright");
const { chromium } = await import("@playwright/test");
const hasChromium = await chromium.launch().then(
  (browser) => browser.close().then(() => true),
  () => false,
);

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A client build in miniature: the given page body, and every host module except `without`. */
function brokenBuild({ body, without }: { body: string; without?: string }): string {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), "boot-check-")));
  dirs.push(dir);
  const files = Object.values(HOST_IMPORT_MAP_IMPORTS).filter((url) => url !== without);
  for (const file of ["assets/index.js", ...files]) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), "export const fixture = 1;");
  }
  writeFileSync(path.join(dir, "index.html"), `<!doctype html><html><head></head><body>${body}</body></html>`);
  return dir;
}

/** Temp files of the run go into `dist`, so its path marks the browser processes of this run. */
function bootCheck(dist: string, env: Record<string, string> = {}): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      [SCRIPT, "--dist", dist, "--timeout", "10000"],
      { env: { ...process.env, TMPDIR: dist, ...env }, timeout: 100_000 },
      (_error, stdout, stderr) => resolve({ code: child.exitCode, output: stdout + stderr }),
    );
  });
}

/** Browser processes of the run that are still alive. Windows has no `ps`; the check runs on the other systems. */
const leftovers = (dist: string): string[] =>
  process.platform === "win32" ? [] : execFileSync("ps", ["-axww", "-o", "command="], { encoding: "utf8" }).split("\n").filter((line) => line.includes(dist));

describe("boot-check.mjs on broken builds (#X1)", () => {
  it.skipIf(!hasChromium).each([
    ["the entry throws", { body: '<script type="module" src="/assets/throws.js"></script>' }, "uncaught error: entry exploded"],
    ["the page stays empty", { body: "" }, "page stayed blank"],
    ["a host module is missing", { body: SHELL, without: "/host/wouter.js" }, "wouter (/host/wouter.js)"],
    ["an inline handler breaks the policy", { body: `${SHELL}<img src="/nope.png" onerror="1">` }, "policy violation: script-src-attr"],
  ])("%s", async (_name, build, message) => {
    const dist = brokenBuild(build);
    writeFileSync(path.join(dist, "assets/throws.js"), 'throw new Error("entry exploded");');
    const { code, output } = await bootCheck(dist);
    expect(output).toContain(message);
    expect(code).toBe(1);
    expect(leftovers(dist)).toEqual([]);
  }, 120_000);

  it("no browser is installed", async () => {
    const dist = brokenBuild({ body: SHELL });
    const { code, output } = await bootCheck(dist, { PLAYWRIGHT_BROWSERS_PATH: path.join(dist, "no-browsers") });
    expect(output).toContain("npx playwright install chromium");
    expect(code).toBe(1);
    expect(leftovers(dist)).toEqual([]);
  }, 120_000);
});
