/** The user's language choice against what an engine can do. See change: add-dictation-plugin. */
import type { EngineDescriptor } from "./contract.js";

/** The engine's code for `language` (exact, else its primary subtag), or undefined when unsupported. */
export function supportedLanguage(engine: EngineDescriptor, language: string): string | undefined {
  const find = (code: string) => engine.languages.find((l) => l.toLowerCase() === code.toLowerCase());
  return find(language) ?? find(language.split("-")[0] ?? "");
}

/** Languages to ask the engine for, main language first; empty when it cannot do the main one. */
export function engineLanguages(engine: EngineDescriptor, main: string, more: readonly string[]): string[] {
  const first = supportedLanguage(engine, main);
  if (!first) return [];
  if (!engine.mixesLanguages) return [first];
  const rest = more.map((l) => supportedLanguage(engine, l)).filter((l): l is string => l !== undefined);
  return [...new Set([first, ...rest])];
}
