/**
 * Context breakdown wire limits + strict shape validator. Pure: shared by the
 * bridge bounds helper and the server gateway so both use the same UTF-8 unit.
 * See change: add-context-breakdown-view (design D7/D8).
 */
import type { ContextBreakdownMessage } from "./protocol.js";

export const CONTEXT_BREAKDOWN_MAX_BYTES = 64 * 1024;
export const CONTEXT_BREAKDOWN_MAX_STRING = 200;
export const CONTEXT_BREAKDOWN_CAPS = { tools: 300, skills: 300, contextFiles: 50, systemBlocks: 50 } as const;

const TOP_KEYS = new Set(["type", "sessionId", "measuredAt", "model", "chars", "counts", "tools", "contextFiles", "skills", "systemBlocks"]);
const TOOL_KINDS = new Set(["builtin", "sdk", "extension", "unknown"]);
const BLOCK_KINDS = new Set(["content", "section", "other"]);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string" && v.length <= CONTEXT_BREAKDOWN_MAX_STRING;
const isNat = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const onlyKeys = (o: Record<string, unknown>, keys: string[]) => Object.keys(o).every((k) => keys.includes(k));

function listOk<T>(v: unknown, cap: number, item: (e: Record<string, unknown>) => boolean): v is T[] {
  return Array.isArray(v) && v.length <= cap && v.every((e) => isObj(e) && item(e));
}
const foldedOk = (e: Record<string, unknown>) => e.folded === undefined || e.folded === true;

/** Strict shape check: no unknown keys, bounded strings/lists, non-negative integer sizes. */
export function isValidContextBreakdown(m: unknown): m is ContextBreakdownMessage {
  if (!isObj(m) || !Object.keys(m).every((k) => TOP_KEYS.has(k))) return false;
  if (m.type !== "context_breakdown" || !isStr(m.sessionId) || !m.sessionId) return false;
  if (!isNat(m.measuredAt)) return false;
  if (m.model !== undefined && !isStr(m.model)) return false;
  const c = m.chars, n = m.counts;
  if (!isObj(c) || !onlyKeys(c, ["systemPrompt", "tools", "projectContext", "skills"])) return false;
  if (!isNat(c.systemPrompt) || !isNat(c.tools) || !isNat(c.projectContext) || !isNat(c.skills)) return false;
  if (!isObj(n) || !onlyKeys(n, ["tools", "contextFiles", "skills"])) return false;
  if (!isNat(n.tools) || !isNat(n.contextFiles) || !isNat(n.skills)) return false;
  const caps = CONTEXT_BREAKDOWN_CAPS;
  return (
    listOk(m.tools, caps.tools, (e) => onlyKeys(e, ["name", "kind", "package", "chars", "folded"]) && isStr(e.name) && typeof e.kind === "string" && TOOL_KINDS.has(e.kind) && (e.package === undefined || isStr(e.package)) && isNat(e.chars) && foldedOk(e)) &&
    listOk(m.contextFiles, caps.contextFiles, (e) => onlyKeys(e, ["path", "chars", "folded"]) && isStr(e.path) && isNat(e.chars) && foldedOk(e)) &&
    listOk(m.skills, caps.skills, (e) => onlyKeys(e, ["name", "chars", "folded"]) && isStr(e.name) && isNat(e.chars) && foldedOk(e)) &&
    listOk(m.systemBlocks, caps.systemBlocks, (e) => onlyKeys(e, ["label", "kind", "chars", "folded"]) && isStr(e.label) && typeof e.kind === "string" && BLOCK_KINDS.has(e.kind) && isNat(e.chars) && foldedOk(e))
  );
}

/** Serialized UTF-8 size gate (≤ 64 KiB). */
export function contextBreakdownWithinSize(m: unknown): boolean {
  return Buffer.byteLength(JSON.stringify(m), "utf8") <= CONTEXT_BREAKDOWN_MAX_BYTES;
}
