/**
 * Bridge frame cap: pure, structure-preserving shortening of an over-cap core
 * `event_forward` frame. Copy-on-write — pi's event object is never mutated.
 *
 * Stages (stop at the first that fits):
 *   1. image / base64 bytes outside `data.message.content` → emptied + `imageTruncated:true`
 *   2. strings over 4 000 chars outside `data.message.content` → prefix + marker
 *   3. image bytes inside `data.message.content`
 *   4. text over 4 000 chars inside `data.message.content`
 *   5. arrays emptied
 * Only plain objects, arrays and strings are walked; other values are opaque.
 * The envelope (`type`, `sessionId`, `replay`, `event.eventType`,
 * `event.timestamp`) is never touched. Size is tracked by byte accounting
 * (UTF-8 + JSON escape overhead) against the measured original, confirmed by
 * at most two serializations.
 *
 * See change: bound-bridge-event-payloads (design D2).
 */
import { isBase64DataCarrier } from "@blackbelt-technology/pi-dashboard-shared/image-block.js";

/** Hard ceiling on one outbound frame: 64 MiB of UTF-8, below the gateway's 100 MiB `maxPayload`. */
export const FRAME_CAP_BYTES = 64 * 1024 * 1024;
/** Characters a shortened string keeps. */
export const TEXT_PREFIX_CHARS = 4_000;
/** Serialized cost of an added `,"imageTruncated":true`. */
const TRUNC_FLAG_BYTES = 22;

export type ShortenStage = 1 | 2 | 3 | 4 | 5;

export type ShortenResult =
  | { verdict: "shortened"; frame: Record<string, unknown>; data: string; stage: ShortenStage; bytes: number }
  | { verdict: "withhold" };

/** True when the serialized frame is over `cap` UTF-8 bytes (length pre-checks; `Buffer.byteLength` only in the ambiguous band). */
export function exceedsCap(data: string, cap: number = FRAME_CAP_BYTES): boolean {
  if (data.length > cap) return true;
  if (data.length * 3 <= cap) return false;
  return Buffer.byteLength(data, "utf8") > cap;
}

type Plain = Record<string, unknown>;

function isPlainObject(v: unknown): v is Plain {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

interface Pass {
  region: "outside" | "content" | "any";
  kind: "image" | "text" | "array";
  /** Net bytes removed (a lower bound of the serialized saving). */
  removed: number;
  /** An edit whose saving was not accounted (array emptying). */
  unaccounted: boolean;
}

/** Walk position: the `data` root, the chat `message` object, or anywhere else. */
const At = { Root: 0, Message: 1, Other: 2 } as const;
type At = (typeof At)[keyof typeof At];

const NEEDS_ESCAPE = /[\u0000-\u001f"\\\ud800-\udfff]/;

/**
 * Serialized size of `s` inside a JSON string (quotes excluded): UTF-8 bytes
 * plus escape overhead, so byte accounting tracks the real saving.
 */
function jsonStringBytes(s: string): number {
  const bytes = Buffer.byteLength(s, "utf8");
  if (!NEEDS_ESCAPE.test(s)) return bytes;
  let extra = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0x22 || c === 0x5c || c === 0x08 || c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d) extra += 1;
    else if (c < 0x20) extra += 5; // \u00XX (6) vs 1 raw byte
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const n = s.charCodeAt(i + 1);
      if (n >= 0xdc00 && n <= 0xdfff) i++; // valid pair: 4 UTF-8 bytes, no escape
      else extra += 3; // lone surrogate: \uXXXX (6) vs 3 replacement bytes
    } else if (c >= 0xd800 && c <= 0xdfff) extra += 3;
  }
  return bytes + extra;
}

function cutText(s: string, pass: Pass): string {
  const bytes = Buffer.byteLength(s, "utf8");
  const cut = `${s.slice(0, TEXT_PREFIX_CHARS)}…[${bytes} bytes truncated by bridge frame cap]`;
  pass.removed += jsonStringBytes(s) - jsonStringBytes(cut);
  return cut;
}

/** Emptied copy of an image block / base64 carrier that still has bytes, else `undefined` (pending placeholders included). */
function emptyImage(b: Plain, pass: Pass): Plain | undefined {
  const flag = b.imageTruncated === true ? 0 : TRUNC_FLAG_BYTES;
  if (typeof b.data === "string" && b.data.length > 0 && (b.type === "image" || isBase64DataCarrier(b))) {
    pass.removed += jsonStringBytes(b.data) - flag;
    return { ...b, data: "", imageTruncated: true };
  }
  if (b.type === "image" && isPlainObject(b.source)) {
    const src = b.source;
    if (typeof src.data === "string" && src.data.length > 0) {
      pass.removed += jsonStringBytes(src.data) - flag;
      return { ...b, source: { ...src, data: "" }, imageTruncated: true };
    }
  }
  return undefined;
}

function walk(node: unknown, pass: Pass, inContent: boolean, at: At): unknown {
  const regionHit = pass.region === "any" || (pass.region === "content") === inContent;
  // A content-only pass never needs to leave the content subtree.
  if (pass.region === "content" && !inContent && at === At.Other) return node;
  if (typeof node === "string") {
    return pass.kind === "text" && regionHit && node.length > TEXT_PREFIX_CHARS ? cutText(node, pass) : node;
  }
  if (Array.isArray(node)) {
    if (pass.kind === "array") {
      if (node.length === 0) return node;
      pass.unaccounted = true;
      return [];
    }
    let out: unknown[] | undefined;
    for (let i = 0; i < node.length; i++) {
      const v = node[i];
      const nv = walk(v, pass, inContent, At.Other);
      if (nv !== v) {
        out ??= node.slice();
        out[i] = nv;
      }
    }
    return out ?? node;
  }
  if (!isPlainObject(node)) return node;
  if (pass.kind === "image" && regionHit) {
    const emptied = emptyImage(node, pass);
    if (emptied) return emptied;
  }
  let out: Plain | undefined;
  for (const key of Object.keys(node)) {
    const v = node[key];
    const childInContent = inContent || (at === At.Message && key === "content");
    // The outside pass skips the content subtree entirely.
    if (pass.region === "outside" && childInContent) continue;
    const nv = walk(v, pass, childInContent, at === At.Root && key === "message" ? At.Message : At.Other);
    if (nv !== v) {
      out ??= { ...node };
      out[key] = nv;
    }
  }
  return out ?? node;
}

const STAGES: ReadonlyArray<Pick<Pass, "region" | "kind">> = [
  { region: "outside", kind: "image" },
  { region: "outside", kind: "text" },
  { region: "content", kind: "image" },
  { region: "content", kind: "text" },
  { region: "any", kind: "array" },
];

/**
 * Shorten an over-cap core `event_forward` frame. `originalBytes` is the
 * measured serialized size, or `undefined` when serializing threw (then the
 * first confirmation runs after stage 4). Never throws.
 */
export function shortenCoreFrame(
  frame: Record<string, unknown>,
  originalBytes: number | undefined,
  cap: number = FRAME_CAP_BYTES,
): ShortenResult {
  try {
    const event = frame.event;
    if (!isPlainObject(event)) return { verdict: "withhold" };
    let data = event.data;
    let estimate = originalBytes ?? Number.POSITIVE_INFINITY;
    let confirms = 0;
    let changedSinceConfirm = false;
    for (let i = 0; i < STAGES.length; i++) {
      const pass: Pass = { ...STAGES[i], removed: 0, unaccounted: false };
      const next = walk(data, pass, false, At.Root);
      if (next !== data) {
        data = next;
        changedSinceConfirm = true;
        estimate = pass.unaccounted ? Number.POSITIVE_INFINITY : estimate - pass.removed;
      }
      const lastStage = i === STAGES.length - 1;
      const forced = lastStage || (originalBytes === undefined && i === 3);
      if (!changedSinceConfirm || (estimate > cap && !forced)) continue;
      if (confirms >= 2) break;
      confirms++;
      changedSinceConfirm = false;
      const out = { ...frame, event: { ...event, data } };
      let str: string;
      try {
        str = JSON.stringify(out);
      } catch (err) {
        // Still too long to serialize (string-length limit): a later stage may fix it.
        if (!(err instanceof RangeError)) throw err;
        estimate = Number.POSITIVE_INFINITY;
        continue;
      }
      const bytes = Buffer.byteLength(str, "utf8");
      if (bytes <= cap) return { verdict: "shortened", frame: out, data: str, stage: (i + 1) as ShortenStage, bytes };
      estimate = bytes;
    }
    return { verdict: "withhold" };
  } catch {
    // Circular / BigInt / string-length / stack-depth: never throw out of the send path.
    return { verdict: "withhold" };
  }
}
