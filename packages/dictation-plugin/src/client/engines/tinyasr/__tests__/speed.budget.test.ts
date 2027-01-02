/** tinyasr keeps up with speech on one thread (test-plan #P1). Needs `TINYASR_MODELS`. See change: add-dictation-plugin. */
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { loadModel } from "../wasm.js";
import { FRAME, modelFiles, modelMissing, readClip, VENDOR } from "./clips.js";

const SECONDS = 60;
const missing = modelMissing("hu");

it.skipIf(missing)(`recognises 60 s of Hungarian faster than real time in under 128 MiB${missing ? ` (skipped: ${missing})` : ""}`, { timeout: 300_000 }, async () => {
  const model = await loadModel(fs.readFileSync(path.join(VENDOR, "tinyasr-relaxed.wasm")), ...modelFiles("hu"));
  const clip = readClip("curry-hu.pcm");
  const session = model.start("hu", "");
  const started = performance.now();
  let words = 0;
  for (let i = 0; i < SECONDS * 16_000; i += FRAME) {
    const frame = Float32Array.from({ length: FRAME }, (_, j) => clip[(i + j) % clip.length]!);
    for (const event of session.push(frame)) if (event.type === "commit") words += event.words.length;
  }
  for (const event of session.finish()) if (event.type === "commit") words += event.words.length;
  const realTimeFactor = (SECONDS * 1000) / (performance.now() - started);
  const mib = model.memoryBytes() / 2 ** 20;
  console.info(`tinyasr: ${realTimeFactor.toFixed(1)}x real time, ${mib.toFixed(0)} MiB, ${words} words`);
  expect(words).toBeGreaterThan(40);
  expect(realTimeFactor).toBeGreaterThan(1);
  expect(mib).toBeLessThan(128);
});
