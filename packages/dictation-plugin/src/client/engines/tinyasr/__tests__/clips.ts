/** Speech clips and, when `TINYASR_MODELS` names a folder with them, the real models. See change: add-dictation-plugin. */
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { TINYASR_LANGUAGES, TINYASR_VAD } from "../../../../shared/engines/tinyasr-manifest.js";

const FIXTURES = path.join(import.meta.dirname, "fixtures");
export const VENDOR = path.resolve(import.meta.dirname, "../../../../../vendor/tinyasr");
export const FRAME = 1_600;

export function readClip(name: string): Float32Array {
  const raw = fs.readFileSync(path.join(FIXTURES, name));
  return Float32Array.from({ length: raw.length / 2 }, (_, i) => raw.readInt16LE(i * 2) / 0x8000);
}
export const readEvents = (name: string) => JSON.parse(fs.readFileSync(path.join(FIXTURES, name), "utf8"));
export const frames = (clip: Float32Array) => Array.from({ length: Math.ceil(clip.length / FRAME) }, (_, i) => clip.slice(i * FRAME, (i + 1) * FRAME));

const models = process.env.TINYASR_MODELS;
const model = (language: string) => TINYASR_LANGUAGES[language]!.model;
export const modelMissing = (language: string): string | undefined => {
  if (!models) return "TINYASR_MODELS is not set to a folder with the model files";
  const missing = [model(language), TINYASR_VAD].find((f) => !fs.existsSync(path.join(models, f)));
  return missing && `${missing} is not in TINYASR_MODELS`;
};
export const modelFiles = (language: string) =>
  [model(language), TINYASR_VAD].map((f) => new Uint8Array(gunzipSync(fs.readFileSync(path.join(models!, f))))) as [Uint8Array, Uint8Array];
