/**
 * The vendored WebAssembly and a recorded run (test-plan #E15). The part with a real
 * model needs `TINYASR_MODELS`. See change: add-dictation-plugin.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { Transcript } from "../../../transcript.js";
import { createTinyasrClient } from "../client.js";
import type { AsrEvent, ToWorker } from "../protocol.js";
import { allAssets, FakeWorker } from "../test-support/harness.js";
import { loadModel } from "../wasm.js";
import { frames, modelFiles, modelMissing, readClip, readEvents, VENDOR } from "./clips.js";

const SPOKEN = "Ask not what your country can do for you";
const BUILDS = ["tinyasr.wasm", "tinyasr-relaxed.wasm"];
const provenance = JSON.parse(fs.readFileSync(path.join(VENDOR, "PROVENANCE.json"), "utf8")) as { files: Record<string, { bytes: number; sha256: string }> };

it.each(BUILDS)("%s is the file its provenance names, and runs", async (name) => {
  const bytes = fs.readFileSync(path.join(VENDOR, name));
  expect({ bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }).toEqual({
    bytes: provenance.files[name]!.bytes,
    sha256: provenance.files[name]!.sha256,
  });
  // No model at hand: the library itself must refuse garbage with a reason.
  await expect(loadModel(bytes, new Uint8Array(64), new Uint8Array(64))).rejects.toThrow(/\w{3}/);
});

it("vendors the licence", () => {
  expect(fs.readFileSync(path.join(VENDOR, "LICENSE"), "utf8")).toContain("Apache License");
});

it("turns the recorded engine events of the clip into its text (#E15)", async () => {
  const recorded = readEvents("ask-not-en.events.json") as AsrEvent[][];
  const answers = recorded.slice(0, -1);
  class Replay extends FakeWorker {
    override hear(message: Extract<ToWorker, { type: "audio" }>) {
      super.hear(message, answers.shift());
    }
    override postMessage(message: ToWorker) {
      super.postMessage(message);
      if (message.type === "finish") queueMicrotask(() => this.finish(recorded.at(-1)));
    }
  }
  const transcript = new Transcript();
  const live: string[] = [];
  const session = await createTinyasrClient(() => new Replay()).open(
    { languages: ["en"], settings: {}, hints: [], prepare: async () => ({}), assets: allAssets },
    (event) => {
      transcript.apply(event);
      if (event.type === "partial") live.push(transcript.all);
    },
    new AbortController().signal,
  );
  for (const frame of frames(readClip("ask-not-en.pcm"))) session.push(frame);
  expect(await session.finish()).toEqual({ complete: true });
  expect(answers).toHaveLength(0);
  expect(transcript.finals.trim()).toBe(SPOKEN);
  expect(live.some((t) => t && SPOKEN.startsWith(t.replace(/\W+$/, "")))).toBe(true);
});

const missing = modelMissing("en");
describe.skipIf(missing)(`with the real model${missing ? ` (skipped: ${missing})` : ""}`, () => {
  it.each(BUILDS)("%s recognises the clip (#E15)", async (name) => {
    const model = await loadModel(fs.readFileSync(path.join(VENDOR, name)), ...modelFiles("en"));
    const session = model.start("en", "");
    const events = frames(readClip("ask-not-en.pcm")).flatMap((f) => session.push(f));
    events.push(...session.finish());
    session.free();
    const text = events.flatMap((e) => (e.type === "commit" ? e.words : [])).map((w) => w.text).join(" ");
    expect(text.replace(/\.+$/, "")).toBe(SPOKEN);
  });
});
