#!/usr/bin/env node
// pi-omni-embed — thin shim over the uv-managed Python sidecar (design D1, change add-omni-embedding-retrieval).
// Runs `uv run --frozen python -m omni_embed <args>` against this package's pyproject.toml/uv.lock. If `uv` is
// not on PATH it prints the install step and exits non-zero WITHOUT spawning any Python. `--help` needs no uv.
import { spawnSync } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);

const HELP = `pi-omni-embed — local omni-modal embedding sidecar for the pi dashboard kb

usage: pi-omni-embed <command> [options]

commands:
  serve               start the loopback embedding service (prints one JSON line with the port)
  pull                download the model weights (the only command that uses the network)
  validate            per-modality encoding-correctness gate (template, benchmark ±3, smoke ≥90%)
  doctor              check uv, ffmpeg, weights, validation
  eval build-srt DIR  build a private text->audio golden set from SRT files (never inside a git repo)

Runs through uv (https://docs.astral.sh/uv/). Per-command options: pi-omni-embed <command> --help
`;

const UV_INSTALL = [
  "pi-omni-embed: `uv` was not found on PATH (the sidecar is a uv-managed Python project).",
  "Install uv, then re-run:",
  "  macOS/Linux:  curl -LsSf https://astral.sh/uv/install.sh | sh     (or: brew install uv)",
  "  Windows:      powershell -c \"irm https://astral.sh/uv/install.ps1 | iex\"",
  "More: https://docs.astral.sh/uv/getting-started/installation/",
].join("\n");

/** First executable `uv` on PATH, or null. */
function findUv() {
  const exts = process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = join(dir, `uv${ext}`);
      try {
        accessSync(candidate, constants.X_OK);
        return candidate;
      } catch {
        /* not here */
      }
    }
  }
  return null;
}

if (args.length === 0 || args[0] === "--help" || args[0] === "-h" || args[0] === "help") {
  process.stdout.write(HELP);
  process.exit(args.length === 0 ? 2 : 0);
}

const uv = findUv();
if (!uv) {
  process.stderr.write(`${UV_INSTALL}\n`);
  process.exit(1);
}

// serve/pull/validate drive the real model → deep tier, unless the fake backend is requested.
const fake = args.includes("fake") || process.env.OMNI_EMBED_BACKEND === "fake";
const deep = ["serve", "pull", "validate"].includes(args[0]) && !fake;

const env = { ...process.env };
env.PYTHONPATH = [join(pkgRoot, "lib"), env.PYTHONPATH].filter(Boolean).join(delimiter);
// Keep the venv in the user's dir, never inside the (possibly read-only, global) package dir.
env.UV_PROJECT_ENVIRONMENT ??= join(env.OMNI_EMBED_HOME ?? join(homedir(), ".pi", "omni-embed"), deep ? "venv-deep" : "venv");

const uvArgs = ["run", "--project", pkgRoot, "--frozen", ...(deep ? ["--extra", "deep"] : []), "python", "-m", "omni_embed", ...args];
const r = spawnSync(uv, uvArgs, { stdio: "inherit", env });
if (r.error) {
  process.stderr.write(`pi-omni-embed: failed to run uv: ${r.error.message}\n`);
  process.exit(1);
}
process.exit(r.status ?? (r.signal ? 128 : 1));
