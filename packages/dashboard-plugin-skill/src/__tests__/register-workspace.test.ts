/** register-workspace.ts: adds a plugin to the monorepo's workspaces, or changes nothing. */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { runSkillScript } from "@blackbelt-technology/pi-dashboard-shared/test-support/run-skill-script.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerWorkspace } from "../scripts/register-workspace.js";

const SCRIPT = fileURLToPath(new URL("../scripts/register-workspace.ts", import.meta.url));

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "register-workspace-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const pkgPath = () => path.join(root, "package.json");

/** A monorepo root with this package.json; returns a nested folder to run from. */
function monorepo(pkg: string): string {
  fs.mkdirSync(path.join(root, "openspec"));
  fs.mkdirSync(path.join(root, "packages", "a"), { recursive: true });
  fs.writeFileSync(pkgPath(), pkg);
  return path.join(root, "packages", "a");
}

describe("register-workspace.ts", () => {
  it("E4: appends the plugin and keeps everything else", () => {
    const before = { name: "repo", workspaces: ["packages/a"], description: "one — two", version: "1.0.0" };
    const cwd = monorepo(JSON.stringify(before));
    const result = runSkillScript(SCRIPT, ["acme-plugin"], { cwd });
    expect(result.status, result.stderr).toBe(0);
    const after = { ...before, workspaces: ["packages/a", "packages/acme-plugin"] };
    expect(fs.readFileSync(pkgPath(), "utf8")).toBe(`${JSON.stringify(after, null, 2)}\n`);
    expect(fs.readdirSync(root).sort()).toEqual(["openspec", "package.json", "packages"]);
  });

  it.each(["packages/*", "packages/acme-plugin"])("E5: leaves package.json untouched when %s covers the plugin", (entry) => {
    const text = `{"workspaces":   ["${entry}"]}`;
    const cwd = monorepo(text);
    const result = runSkillScript(SCRIPT, ["acme-plugin"], { cwd });
    expect(result.status, result.stderr).toBe(0);
    expect(fs.readFileSync(pkgPath(), "utf8")).toBe(text);
  });

  it("X1: fails outside the monorepo without touching a file", () => {
    fs.writeFileSync(pkgPath(), "{}");
    const result = runSkillScript(SCRIPT, ["acme-plugin"], { cwd: root });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Not inside the dashboard monorepo");
    expect(fs.readdirSync(root)).toEqual(["package.json"]);
    expect(fs.readFileSync(pkgPath(), "utf8")).toBe("{}");
  });

  it("ignores a file named openspec on the way up", () => {
    const cwd = monorepo('{"workspaces":[]}');
    fs.writeFileSync(path.join(cwd, "openspec"), "");
    fs.writeFileSync(path.join(cwd, "package.json"), "{}");
    registerWorkspace(cwd, "acme-plugin");
    expect(fs.readFileSync(path.join(cwd, "package.json"), "utf8")).toBe("{}");
    expect(JSON.parse(fs.readFileSync(pkgPath(), "utf8")).workspaces).toEqual(["packages/acme-plugin"]);
  });

  it("refuses a workspaces value that is not an array", () => {
    const cwd = monorepo('{"workspaces":{"packages":[]}}');
    expect(() => registerWorkspace(cwd, "acme-plugin")).toThrow(/not an array/);
  });
});
