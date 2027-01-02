#!/usr/bin/env node
/**
 * Downloads the pinned model of the given languages, and the voice detector, for the tests that
 * need `TINYASR_MODELS`. Each file is checked against the manifest's SHA-256; a good copy is kept.
 *
 *   node scripts/fetch-tinyasr-models.mjs <dir> <language>...
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { TINYASR_COMMIT, TINYASR_FILES, TINYASR_LANGUAGES, TINYASR_VAD } from "../src/shared/engines/tinyasr-manifest.ts";

const ATTEMPTS = 3;
const [dir, ...languages] = process.argv.slice(2);
const unknown = languages.filter((l) => !Object.hasOwn(TINYASR_LANGUAGES, l));
if (!dir || languages.length === 0 || unknown.length > 0) {
  console.error(unknown.length > 0 ? `unknown language: ${unknown.join(", ")}` : "usage: fetch-tinyasr-models.mjs <dir> <language>...");
  process.exit(2);
}

const matches = (name, bytes) => createHash("sha256").update(bytes).digest("hex") === TINYASR_FILES[name].sha256;

async function download(name) {
  const res = await fetch(`https://raw.githubusercontent.com/dkaraush/tinyasr/${TINYASR_COMMIT}/models/${name}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (!matches(name, bytes)) throw new Error("SHA-256 does not match the manifest");
  return bytes;
}

mkdirSync(dir, { recursive: true });
for (const name of new Set([...languages.map((l) => TINYASR_LANGUAGES[l].model), TINYASR_VAD])) {
  const file = path.join(dir, name);
  if (existsSync(file) && matches(name, readFileSync(file))) {
    console.log(`${name}: kept`);
    continue;
  }
  for (let attempt = 1; ; attempt++) {
    try {
      writeFileSync(file, await download(name));
      console.log(`${name}: downloaded`);
      break;
    } catch (err) {
      if (attempt === ATTEMPTS) throw new Error(`${name}: ${err.message}`, { cause: err });
      console.warn(`${name}: ${err.message}, retrying`);
    }
  }
}
