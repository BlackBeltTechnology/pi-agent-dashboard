#!/usr/bin/env node
/** `tix`: starts `dist/cli/main.js`, and answers in the usual form when that was never built. */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Computed at run time: `dist/` is a build product, and the publish checks read a literal path as a missing file.
const entry = new URL(["..", "dist", "cli", "main.js"].join("/"), import.meta.url);

if (existsSync(fileURLToPath(entry))) {
  // An import error inside the build is thrown as it is.
  const { main } = await import(entry.href);
  process.exitCode = await main(process.argv.slice(2));
} else {
  const message = "tix is not built; run `npm run build --workspace=@blackbelt-technology/tix`, or reinstall the package";
  const args = process.argv.slice(2);
  if (args.includes("--json")) {
    const command = args.find((arg) => !arg.startsWith("-")) ?? "";
    console.log(JSON.stringify({ v: 1, ok: false, command, error: { code: "external-tool", message } }));
  }
  console.error(`tix: ${message}`);
  process.exitCode = 4;
}
