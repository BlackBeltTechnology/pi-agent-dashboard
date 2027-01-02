/** tinyasr: on-device engine, WebAssembly in a Web Worker. See change: add-dictation-plugin (design D8). */
import type { EngineAsset, EngineDescriptor } from "../contract.js";
import { TINYASR_COMMIT, TINYASR_FILES, TINYASR_LANGUAGES, TINYASR_VAD } from "./tinyasr-manifest.js";

function asset(name: string): EngineAsset {
  const file = TINYASR_FILES[name];
  if (!file) throw new Error(`tinyasr manifest has no ${name}`);
  return { name, ...file, url: `https://raw.githubusercontent.com/dkaraush/tinyasr/${TINYASR_COMMIT}/models/${name}` };
}

const vad = asset(TINYASR_VAD);

export const tinyasr: EngineDescriptor = {
  id: "tinyasr",
  label: "tinyasr",
  processing: "on-device",
  languages: Object.keys(TINYASR_LANGUAGES),
  mixesLanguages: false,
  acceptsHints: true,
  notes: ["Audio never leaves this device.", "Can miss phrases, so check the text."],
  settings: [],
  assets: Object.fromEntries(Object.entries(TINYASR_LANGUAGES).map(([language, { model }]) => [language, [asset(model), vad]])),
};
