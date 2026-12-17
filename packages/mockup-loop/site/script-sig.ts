// GENERIC script signature (pure): a stable serialisation of a frame's whole script (every field, keys sorted,
// functions by source text). A started pane whose signature changes on a hot update is unloaded (Play overlay, new
// step bar). See change: fix-mock-site-stability (design D2).
import type { ScriptStep } from "./script.ts";

export function scriptSig(script: ScriptStep[] | undefined): string {
  if (!script?.length) return "";
  return JSON.stringify(script.map((s) => Object.keys(s).sort().map((k) => {
    const v = (s as unknown as Record<string, unknown>)[k];
    return [k, typeof v === "function" ? `fn:${v.toString()}` : v];
  })));
}
