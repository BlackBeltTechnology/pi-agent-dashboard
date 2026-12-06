#!/usr/bin/env node
// Thin launcher: run the on-demand LoRA dataset exporter via the tsx CLI.
// Uses process.execPath (no `npx`, no shell): works on Windows and forwards args verbatim.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const entry = join(here, "..", "src", "lora", "main.ts");
const tsxCli = createRequire(import.meta.url).resolve("tsx/cli");
const res = spawnSync(process.execPath, [tsxCli, entry, ...process.argv.slice(2)], {
  stdio: "inherit",
});
if (res.error) console.error(res.error.message);
process.exit(res.status ?? 1);
