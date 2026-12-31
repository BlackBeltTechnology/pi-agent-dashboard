/**
 * `scripts/precompress.mjs` gzips every compressible build asset, the pdf.js `.mjs` worker included
 * (#1454). The script finds `dist/` from its own location, so a copy runs against a temp folder.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { afterEach, beforeEach, expect, it } from "vitest";

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../scripts/precompress.mjs");
let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "precompress-"));
  fs.mkdirSync(path.join(root, "scripts"));
  fs.mkdirSync(path.join(root, "dist", "assets"), { recursive: true });
  fs.copyFileSync(SCRIPT, path.join(root, "scripts", "precompress.mjs"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it.each(["app.js", "pdf.worker.min-abc.mjs"])("writes a gzip twin for %s", (name) => {
  const asset = path.join(root, "dist", "assets", name);
  const source = "export const x = 1;\n".repeat(200);
  fs.writeFileSync(asset, source);
  execFileSync(process.execPath, [path.join(root, "scripts", "precompress.mjs")]);
  expect(zlib.gunzipSync(fs.readFileSync(`${asset}.gz`)).toString()).toBe(source);
});
