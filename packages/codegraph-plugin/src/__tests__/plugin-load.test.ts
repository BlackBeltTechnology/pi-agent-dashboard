/**
 * The plugin loads with its driver in every install shape (checkout, worktree, packaged app).
 *
 * The logged failure `Cannot find package '@blackbelt-technology/pi-dashboard-codegraph-driver' imported from
 * …/packages/codegraph-plugin/src/server/index.ts` was ENVIRONMENTAL: the server loaded the plugin after the
 * code-plane merge landed but before `pnpm install` had linked the new workspace package (all four server.log
 * occurrences predate the root `node_modules/@blackbelt-technology/pi-dashboard-codegraph-driver` link, and the
 * plugin has loaded cleanly since). Nothing in the package metadata was wrong, so the fix is a startup resolution
 * guard (this file) plus an actionable loader message (`explainPluginLoadError`).
 *
 * See change: codegraph-project-config-wizard (tasks 6.3, 6.13; test-plan X21).
 */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import url from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { explainPluginLoadError } from "../../../dashboard-plugin-runtime/src/server/load-error-hint.js";

const run = promisify(execFile);
const DRIVER = "@blackbelt-technology/pi-dashboard-codegraph-driver";
const here = path.dirname(url.fileURLToPath(import.meta.url));
const REPO = path.resolve(here, "..", "..", "..", "..");
const PLUGIN_ENTRY = path.join(REPO, "packages", "codegraph-plugin", "src", "server", "index.ts");
const DRIVER_DIR = path.join(REPO, "packages", "codegraph-driver");

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A worktree-shaped layout OUTSIDE any repo: `<root>/.worktrees/wt/packages/codegraph-plugin/src/server/entry.mjs`. */
function worktreeLayout(link: "package" | "root" | "none"): { entry: string } {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "cg-load-")));
  tmps.push(root);
  const wt = path.join(root, ".worktrees", "wt");
  const server = path.join(wt, "packages", "codegraph-plugin", "src", "server");
  mkdirSync(server, { recursive: true });
  const entry = path.join(server, "entry.mjs");
  writeFileSync(entry, `try { console.log("OK " + import.meta.resolve(${JSON.stringify(DRIVER)})); } catch (e) { console.log("ERR " + e.message); }\n`);
  if (link !== "none") {
    const nm = link === "package" ? path.join(wt, "packages", "codegraph-plugin", "node_modules") : path.join(wt, "node_modules");
    mkdirSync(path.join(nm, "@blackbelt-technology"), { recursive: true });
    symlinkSync(DRIVER_DIR, path.join(nm, DRIVER));
  }
  return { entry };
}

const resolveFrom = async (entry: string): Promise<string> => (await run(process.execPath, [entry])).stdout.trim();

describe("plugin loads with its driver (X21)", () => {
  it("this checkout: the plugin server entry resolves the driver INSIDE the same checkout (not another checkout's stale copy)", () => {
    const resolved = createRequire(PLUGIN_ENTRY).resolve(DRIVER);
    expect(path.resolve(resolved).startsWith(`${DRIVER_DIR}${path.sep}`)).toBe(true);
  });

  it("this checkout: importing the plugin server entry registers a function with no `Cannot find package`", async () => {
    const mod = (await import("../server/index.js")) as { default: unknown; registerWithDriver: unknown };
    expect(typeof mod.default).toBe("function");
    expect(typeof mod.registerWithDriver).toBe("function");
  });

  it.each(["package", "root"] as const)("worktree-shaped layout with a %s-level workspace link · the driver resolves", async (link) => {
    const { entry } = worktreeLayout(link);
    const out = await resolveFrom(entry);
    expect(out.startsWith("OK ")).toBe(true);
    expect(out).toContain(path.join("packages", "codegraph-driver", "src", "index.ts"));
  });

  it("reproduction: the same layout BEFORE `pnpm install` fails with `Cannot find package` — and the loader message says how to fix it", async () => {
    const { entry } = worktreeLayout("none");
    const out = await resolveFrom(entry);
    expect(out).toMatch(new RegExp(`^ERR Cannot find package '${DRIVER}' imported from `));
    const explained = explainPluginLoadError(out.replace(/^ERR /, ""));
    expect(explained).toContain("pnpm install");
    expect(explained).toContain(DRIVER);
  });

  it("the driver is a declared dependency and its `.` export exists (a link is all a install has to provide)", () => {
    const pkg = JSON.parse(readFileSync(path.join(REPO, "packages", "codegraph-plugin", "package.json"), "utf8")) as { dependencies: Record<string, string> };
    expect(pkg.dependencies[DRIVER]).toBeTruthy();
    const driverPkg = JSON.parse(readFileSync(path.join(DRIVER_DIR, "package.json"), "utf8")) as { exports: Record<string, string> };
    expect(existsSync(path.join(DRIVER_DIR, driverPkg.exports["."]!))).toBe(true);
  });

  it("packaged app: the driver is a bundled workspace package and the plugin is a bundled plugin", () => {
    const bundle = readFileSync(path.join(REPO, "packages", "electron", "scripts", "bundle-server.mjs"), "utf8");
    expect(bundle).toMatch(/BUNDLED_WORKSPACE_PKGS[\s\S]*?"codegraph-driver"/);
    const server = JSON.parse(readFileSync(path.join(REPO, "packages", "server", "package.json"), "utf8")) as { piDashboard: { bundledPlugins: string[] } };
    expect(server.piDashboard.bundledPlugins).toContain("codegraph-plugin");
  });
});
