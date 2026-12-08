/**
 * Fixtures for config/trust tests: a temp project (optionally a real git repo) with a
 * `.pi/openspec-pipeline.json`, an isolated HOME, and an in-process `config` runner that
 * shares the CLI's code path (`runConfig`).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runConfig } from "../../config.ts";

export type Json = Record<string, unknown>;

/** `fs.mkdtempSync` + `realpath` (macOS `/var` → `/private/var`), so literal-path asserts hold. */
export function tmpDir(prefix = "osp-"): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

export const BASE: Json = { version: 1, git: { baseBranch: "main" }, isolation: { mode: "branch" } };

/** Deep merge for plain objects (arrays and scalars replace). */
export function merge(a: Json, b: Json): Json {
  const out: Json = { ...a };
  for (const [k, v] of Object.entries(b)) {
    const cur = out[k];
    out[k] =
      v && typeof v === "object" && !Array.isArray(v) && cur && typeof cur === "object" && !Array.isArray(cur)
        ? merge(cur as Json, v as Json)
        : v;
  }
  return out;
}

export function writeConfig(root: string, config: unknown): void {
  fs.mkdirSync(path.join(root, ".pi"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".pi", "openspec-pipeline.json"),
    typeof config === "string" ? config : JSON.stringify(config, null, 2),
  );
}

export function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@example.com",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@example.com",
    },
  }).trim();
}

export interface Project {
  root: string;
  home: string;
  dispose(): void;
}

/** A temp project holding `config` (object or raw string); `gitRepo` makes it a repo with the config committed. */
export function makeProject(config: unknown, opts: { gitRepo?: boolean } = {}): Project {
  const root = tmpDir("osp-proj-");
  const home = tmpDir("osp-home-");
  writeConfig(root, config);
  if (opts.gitRepo) {
    git(root, "init", "-q", "-b", "main");
    git(root, "add", "-A");
    git(root, "commit", "-q", "-m", "init");
  }
  return {
    root,
    home,
    dispose: () => {
      fs.rmSync(root, { recursive: true, force: true });
      fs.rmSync(home, { recursive: true, force: true });
    },
  };
}

/** Run `config <argv>` in-process in `cwd` with an isolated HOME. */
export function cfg(p: Pick<Project, "root" | "home">, argv: string[] = ["--json"], cwd = p.root) {
  return runConfig(argv, { cwd, home: p.home });
}

/** Resolve and parse the JSON output; throws when the exit code is not 0. */
export function resolved(p: Pick<Project, "root" | "home">, argv: string[] = ["--json"], cwd = p.root): Json & {
  configHash: string;
  commandsHash: string;
} {
  const r = cfg(p, argv, cwd);
  if (r.code !== 0) throw new Error(`config exited ${r.code}: ${r.stderr}`);
  return JSON.parse(r.stdout);
}

export const HASH_RE = /^[0-9a-f]{64}$/;

/** Install a fake `eng-disciplines` into `<home>/.pi/agent/npm/node_modules` (the user-scope layout). */
export function installEngDisciplines(home: string): string {
  const dir = path.join(home, ".pi", "agent", "npm", "node_modules", "@blackbelt-technology", "pi-dashboard-eng-disciplines");
  fs.mkdirSync(path.join(dir, ".pi", "skills", "review-code"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".pi", "skills", "review-code", "SKILL.md"), "# review-code\n");
  return dir;
}
