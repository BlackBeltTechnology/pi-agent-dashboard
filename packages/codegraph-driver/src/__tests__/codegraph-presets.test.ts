/**
 * Marker-based presets (test-plan E7–E9). See change: codegraph-project-config-wizard (tasks 1.3, 1.12–1.14).
 */
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CODEGRAPH_BUILTIN_DEPRIORITIZE_DIRS, CODEGRAPH_BUILTIN_SKIP_DIRS, CODEGRAPH_PIN, PRESET_CANDIDATES, type PresetId, resolvePreset } from "../index.js";
import { tmp } from "./fake-codegraph.js";
import { findRealCodegraph, installedSkipDirs, REAL_SKIP_REASON } from "./real-codegraph.js";

const real = await findRealCodegraph();

function project(files: Record<string, string>, dirs: string[] = []): string {
  const root = tmp("cg-preset-");
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), text);
  }
  for (const d of dirs) mkdirSync(path.join(root, d), { recursive: true });
  return root;
}
const norm = (entry: string) => entry.replace(/^\/+|\/+$/g, "");
const ALL_IDS: PresetId[] = ["monorepo", "node-ts", "python", "empty"];

describe("preset resolution from markers", () => {
  it.each([
    ["pnpm-workspace.yaml", { "pnpm-workspace.yaml": "packages:\n  - 'packages/*'\n" }, "monorepo"],
    ["package.json with workspaces array", { "package.json": '{"workspaces":["packages/*"]}' }, "monorepo"],
    ["package.json with workspaces object", { "package.json": '{"workspaces":{"packages":["a"]}}' }, "monorepo"],
    ["package.json only", { "package.json": '{"name":"x"}' }, "node-ts"],
    ["unparseable package.json", { "package.json": "{nope" }, "node-ts"],
    ["pyproject.toml", { "pyproject.toml": "[project]\nname='x'\n" }, "python"],
    ["requirements.txt", { "requirements.txt": "flask\n" }, "python"],
    ["setup.py", { "setup.py": "from setuptools import setup\n" }, "python"],
    ["Cargo.toml with [workspace]", { "Cargo.toml": '[package]\nname="x"\n\n[workspace]\nmembers=["a"]\n' }, "monorepo"],
    ["Cargo.toml without [workspace]", { "Cargo.toml": '[package]\nname="x"\n' }, "empty"],
    ["Cargo.toml mentioning [workspace] only in a comment/string", { "Cargo.toml": '# [workspace]\n[package]\ndescription="a [workspace] here"\n' }, "empty"],
    ["no markers", { "README.md": "hi" }, "empty"],
    ["package.json + pyproject.toml (Node wins, spec order)", { "package.json": "{}", "pyproject.toml": "" }, "node-ts"],
    ["workspace marker beats package.json", { "package.json": "{}", "pnpm-workspace.yaml": "" }, "monorepo"],
  ] as const)("E7: %s → %s", async (_label, files, expected) => {
    expect((await resolvePreset(project({ ...files }))).id).toBe(expected);
  });

  it("a missing root resolves to the empty preset instead of throwing", async () => {
    expect((await resolvePreset(path.join(tmp(), "nope"))).id).toBe("empty");
  });

  it("an empty preset proposes nothing", async () => {
    expect(await resolvePreset(project({}))).toMatchObject({ id: "empty", exclude: [], include: [], deprioritize: [] });
  });
});

describe("only existing conventional folders are proposed", () => {
  it("E9: playwright-report/ absent → omitted; present → proposed", async () => {
    const without = await resolvePreset(project({ "package.json": "{}" }));
    expect(without.exclude).not.toContain("playwright-report/");
    const withDir = await resolvePreset(project({ "package.json": "{}" }, ["playwright-report"]));
    expect(withDir.exclude).toContain("playwright-report/");
  });

  it("Python proposes htmlcov/ only when present; scripts/ and tools/ go to deprioritize", async () => {
    const root = project({ "pyproject.toml": "" }, ["htmlcov", "scripts", "tools"]);
    expect(await resolvePreset(root)).toMatchObject({ id: "python", exclude: ["htmlcov/"], deprioritize: ["scripts/", "tools/"] });
    expect((await resolvePreset(project({ "pyproject.toml": "" }))).exclude).toEqual([]);
  });

  it.skipIf(process.platform === "win32")("a symlink or a plain file with a conventional name is not a folder", async () => {
    const root = project({ "package.json": "{}", scripts: "not a dir" });
    symlinkSync(tmp(), path.join(root, "playwright-report"));
    const preset = await resolvePreset(root);
    expect(preset.exclude).toEqual([]);
    expect(preset.deprioritize).toEqual([]);
  });
});

describe("no preset entry duplicates a CodeGraph built-in (E8)", () => {
  const dirsOf = (list: string[]) => list.map(norm);

  it.each(ALL_IDS)("%s: candidate table has no built-in skip or deprioritization (embedded 1.6.7 lists)", (id) => {
    for (const e of PRESET_CANDIDATES[id].exclude) expect(CODEGRAPH_BUILTIN_SKIP_DIRS.has(norm(e)), e).toBe(false);
    for (const e of PRESET_CANDIDATES[id].deprioritize) expect(CODEGRAPH_BUILTIN_DEPRIORITIZE_DIRS.has(norm(e)), e).toBe(false);
  });

  it("with every candidate folder present, the resolved presets still contain no built-in", async () => {
    const markers: Record<PresetId, Record<string, string>> = {
      monorepo: { "pnpm-workspace.yaml": "" },
      "node-ts": { "package.json": "{}" },
      python: { "pyproject.toml": "" },
      empty: {},
    };
    for (const id of ALL_IDS) {
      const dirs = [...PRESET_CANDIDATES[id].exclude, ...PRESET_CANDIDATES[id].deprioritize].map(norm);
      const preset = await resolvePreset(project(markers[id], dirs));
      expect(preset.id).toBe(id);
      for (const e of dirsOf(preset.exclude)) expect(CODEGRAPH_BUILTIN_SKIP_DIRS.has(e), `${id}: ${e}`).toBe(false);
      for (const e of dirsOf(preset.deprioritize)) expect(CODEGRAPH_BUILTIN_DEPRIORITIZE_DIRS.has(e), `${id}: ${e}`).toBe(false);
      // only existing folders: every proposed entry was created above
      expect(preset.exclude.length + preset.deprioritize.length).toBe(dirs.length);
    }
  });

  it.skipIf(!real)(`the embedded skip list equals the installed CodeGraph's DEFAULT_IGNORE_DIRS — ${REAL_SKIP_REASON}`, () => {
    const installed = real ? installedSkipDirs(real) : undefined;
    if (!installed) return; // layout not the npm one: nothing to compare against
    // The embedded list is the PINNED version's; a newer/older install only has to stay free of preset entries.
    if (real?.version === CODEGRAPH_PIN) expect([...CODEGRAPH_BUILTIN_SKIP_DIRS].filter((d) => d !== ".git" && d !== ".codegraph").sort()).toEqual([...installed].sort());
    for (const id of ALL_IDS) for (const e of PRESET_CANDIDATES[id].exclude) expect(installed, e).not.toContain(norm(e));
  });
});
