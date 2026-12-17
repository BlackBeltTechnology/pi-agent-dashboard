// GENERIC script signature (pure): a stable serialisation of a frame's whole script (every field, keys sorted,
// functions by source text) plus the fixtures it installs (the factory's source and its result, functions by source text, RegExps by source). A started
// pane whose signature changes on a hot update is unloaded (Play overlay, new step bar): its runtime installed the old
// script and fixtures. See change: fix-mock-site-stability (design D2).
import type { Fixtures } from "./fixtures.ts";
import type { ScriptStep } from "./script.ts";

const fnText = (_k: string, v: unknown) => (typeof v === "function" ? `fn:${v.toString()}` : v instanceof RegExp ? `re:${v}` : v);

/** The factory's own source (its local constants) plus what it returns (module-level data it reads). */
function fixturesSig(fixtures: () => Fixtures): string {
  let out: string;
  try { out = JSON.stringify(fixtures(), fnText); } catch { out = "throws"; }
  return `fx:${fixtures.toString()}:${out}`;
}

export function scriptSig(script: ScriptStep[] | undefined, fixtures?: () => Fixtures): string {
  const fx = fixtures ? fixturesSig(fixtures) : "";
  if (!script?.length) return fx;
  return JSON.stringify(script.map((s) => Object.keys(s).sort().map((k) => {
    const v = (s as unknown as Record<string, unknown>)[k];
    return [k, typeof v === "function" ? `fn:${v.toString()}` : v];
  }))) + fx;
}
