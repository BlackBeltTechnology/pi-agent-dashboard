/**
 * Run a skill's TypeScript helper the way its SKILL.md does — through tsx — from the folders a user can have it in.
 * Node refuses to strip types below `node_modules`, and a "run only when executed directly" guard can be silently
 * false behind a symlink or without a `package.json`; only a launch from those layouts shows it.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { spawnSync } from "../platform/exec.js";

/** tsx's command-line entry; start it with `process.execPath`. */
export const TSX_CLI = createRequire(import.meta.url).resolve("tsx/cli");

export function runSkillScript(script: string, args: string[], options: { cwd: string; env?: NodeJS.ProcessEnv }) {
  return spawnSync<string>(process.execPath, [TSX_CLI, script, ...args], { encoding: "utf8", ...options });
}

/** Writes an executable Node script `name` into `dir`, to stand in for a command on PATH. */
export function writeFakeCommand(dir: string, name: string, source: string): string {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, `#!${process.execPath}\n${source}\n`, { mode: 0o755 });
  return file;
}

/** `[layout name, script path]` for the three install layouts, created below `tmp`. */
export function installLayouts(tmp: string, packageDir: string, script: string): Array<[layout: string, script: string]> {
  const copied = path.join(tmp, "copied", "node_modules", "skill-package");
  fs.cpSync(path.join(packageDir, "package.json"), path.join(copied, "package.json"));
  fs.cpSync(path.join(packageDir, path.dirname(script)), path.join(copied, path.dirname(script)), { recursive: true });

  const linked = path.join(tmp, "linked", "node_modules", "skill-package");
  fs.mkdirSync(path.dirname(linked), { recursive: true });
  fs.symlinkSync(packageDir, linked, "dir");

  const bare = path.join(tmp, "bare");
  fs.cpSync(path.join(packageDir, path.dirname(script)), bare, { recursive: true });

  return [
    ["copied below node_modules", path.join(copied, script)],
    ["symlinked below node_modules", path.join(linked, script)],
    ["copied to a folder without package.json", path.join(bare, path.basename(script))],
  ];
}
