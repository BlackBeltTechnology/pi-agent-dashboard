/** Plugin config (`plugins.dictation.*`), read leniently by both halves. See change: add-dictation-plugin. */
import { MAX_HINTS } from "./hints.js";

export const DEFAULT_SHORTCUT = "Ctrl+M";
export const NO_FALLBACK = "none";

export interface DictationConfig {
  engine: string;
  /** Empty: the browser's language. */
  language: string;
  moreLanguages: string[];
  fallback: string;
  shortcut: string;
  hints: string[];
  contextHints: boolean;
  engines: Record<string, Record<string, string>>;
}

const str = (v: unknown, fallback: string) => (typeof v === "string" && v ? v : fallback);
const strings = (v: unknown, max: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, max) : []);
const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function parseDictationConfig(raw: unknown, defaultEngine: string): DictationConfig {
  const c = record(raw);
  const engines: DictationConfig["engines"] = {};
  for (const [id, values] of Object.entries(record(c.engines))) {
    engines[id] = Object.fromEntries(Object.entries(record(values)).filter((e): e is [string, string] => typeof e[1] === "string"));
  }
  return {
    engine: str(c.engine, defaultEngine),
    language: str(c.language, ""),
    moreLanguages: strings(c.moreLanguages, 20),
    fallback: str(c.fallback, NO_FALLBACK),
    shortcut: str(c.shortcut, DEFAULT_SHORTCUT),
    hints: strings(c.hints, MAX_HINTS),
    contextHints: c.contextHints === true,
    engines,
  };
}
