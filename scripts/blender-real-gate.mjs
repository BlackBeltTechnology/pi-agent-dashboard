#!/usr/bin/env node
/**
 * `blender-real` CI gate: does this run touch packages/blender or its inputs?
 * Node-native replacement of the former bash step so it runs under bash and pwsh.
 * Writes `run=true|false` to the GITHUB_OUTPUT file.
 * See change: rehearse-runtime-asset-matrix (design D3b).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

export const TOUCH_RE =
  /^(packages\/(blender|shared)\/|\.github\/workflows\/ci\.yml$|vitest\.config\.ts$|pnpm-lock\.yaml$|package\.json$|scripts\/blender-real-gate\.mjs$|scripts\/assert-blender-real-executed\.mjs$)/;

export const SKIP_NOTICE = "::notice::diff does not touch packages/blender or its inputs; real-runtime leg skipped";

/** Default git runner: returns stdout, throws on non-zero exit. */
export function defaultGit(args) {
  const r = spawnSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed (exit ${r.status}): ${r.stderr}`);
  return r.stdout;
}

/**
 * @param {{ event?: string, baseRef?: string, outputFile?: string, git?: (args: string[]) => string, log?: (line: string) => void }} opts
 * @returns {boolean} the `run` verdict
 */
export function runGate({ event, baseRef, outputFile, git = defaultGit, log = console.log }) {
  let run = true;
  if (event === "pull_request") {
    git(["fetch", "--no-tags", "origin", baseRef]);
    const files = git(["diff", "--name-only", `origin/${baseRef}...HEAD`]).split(/\r?\n/);
    run = files.some((f) => TOUCH_RE.test(f.trim()));
    if (!run) log(SKIP_NOTICE);
  }
  if (outputFile) fs.appendFileSync(outputFile, `run=${run}\n`);
  return run;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    runGate({
      event: process.env.EVENT ?? process.env.GITHUB_EVENT_NAME,
      baseRef: process.env.BASE_REF ?? process.env.GITHUB_BASE_REF,
      outputFile: process.env.GITHUB_OUTPUT,
    });
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
