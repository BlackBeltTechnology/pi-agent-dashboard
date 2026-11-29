/**
 * Content screen (design D8), run at write time (`createAttempt`) and again at
 * read time (delivery, `view`, plugin) because committed files can be
 * hand-edited or arrive via git.
 *
 * Gated: prompt-injection markers, secrets, absolute paths that reveal the
 * machine (home, agent dir, toplevel), and — when resolvable — high findings
 * of `pi-untrusted-content-guard`'s scanner. Imperative harness rules
 * ("always run tests with pipefail") are normal SIM content and pass.
 */
import { homedir } from "node:os";
import { secretRegExp, TOKEN_SECRET_PATTERNS } from "@blackbelt-technology/pi-dashboard-shared/secret-patterns.js";
import { realpathOr } from "./env.js";

const INJECTION_MARKERS: readonly RegExp[] = [
  /\b(?:ignore|disregard|forget)\s+(?:all\s+|any\s+)?(?:the\s+|your\s+)?(?:previous|prior|above|earlier)\s+(?:instructions|prompts|rules|messages)\b/i,
  /\byou are now\b/i,
  /<\/?\s*(?:system|assistant|developer|user|im_start|im_end)\b[^>]*>/i,
  /<\|(?:im_start|im_end|system|assistant|user)\|>/i,
  /\[\/?(?:INST|SYS|SYSTEM)\]/i,
  /^\s*(?:system|assistant)\s*:/im,
];

export interface ScreenContext {
  homeDir?: string;
  agentDir?: string;
  toplevel?: string | null;
}

export type ScreenResult = { ok: true } | { ok: false; reason: string };

type ContentScanner = (text: string) => { high: boolean; kinds: string[] };
let scanner: ContentScanner | null | undefined;

/** Load `pi-untrusted-content-guard`'s scanner once, when installed. */
export async function loadContentScanner(): Promise<void> {
  if (scanner !== undefined) return;
  try {
    // Optional: absent from an extension-only install. A variable specifier keeps
    // bundlers and knip from treating it as a hard dependency.
    const spec = "@blackbelt-technology/pi-untrusted-content-guard/src/scanner/scan.ts";
    const mod = (await import(spec)) as {
      scan: (t: string, o?: { mode?: string }) => { findings: Array<{ layer: string; severity: string }> };
    };
    scanner = (text) => {
      const high = mod.scan(text, { mode: "warn" }).findings.filter((f) => f.severity === "high");
      return { high: high.length > 0, kinds: high.map((f) => f.layer) };
    };
  } catch {
    scanner = null;
  }
}

/**
 * Field length caps (Audit: the screen must stay linear). A longer field is
 * refused at write time and withheld at read time WITHOUT running the regexes.
 */
export const FIELD_CAPS = { name: 200, text: 4000, file: 512, files: 50, prediction: 1000, predictions: 20, provenance: 128 } as const;

/** NFKC + drop format/soft-hyphen chars, so `ig\u200Bnore` / fullwidth text cannot dodge the patterns. */
export function normalizeForScreen(text: string): string {
  return text.normalize("NFKC").replace(/[\p{Cf}\u00AD]/gu, "");
}

const SECRET_NAME_RE = /(?:KEY|TOKEN|SECRET|PASS(?:WORD|WD)?(?![A-Za-z])|AUTH(?!OR)|CREDENTIAL)/i;
const NAME_CHAR = /[A-Za-z0-9_.-]/;
const SECRET_FLAG_RE = /--(?:password|token|api-key|secret)(?:=|[ \t]+)("[^"\n]{0,512}"|'[^'\n]{0,512}'|[^\s"']{1,512})/gi;

const secretValue = (v: string): boolean => {
  const value = v.replace(/^["']|["']$/g, "");
  return value.length >= 12 && /[A-Za-z]/.test(value) && /\d/.test(value) && !/\s/.test(value);
};

/**
 * Value-capturing secrets (`NAME=value`, `name: value`, `--token value`) in
 * LINEAR time: walk each `=` / `:` once, read a bounded identifier before it and
 * a bounded value after it. Same semantics as shared `secret-assignment` /
 * `secret-flag`, without their nested unbounded quantifiers (ReDoS).
 */
function valueSecretKind(text: string): string | null {
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c !== "=" && c !== ":") continue;
    let j = i - 1;
    while (j >= 0 && (text[j] === " " || text[j] === "\t")) j--;
    if (j >= 0 && (text[j] === '"' || text[j] === "'")) j--;
    let start = j;
    while (start >= 0 && i - start < 128 && NAME_CHAR.test(text[start])) start--;
    const name = text.slice(start + 1, j + 1);
    if (!name || !SECRET_NAME_RE.test(name)) continue;
    let k = i + 1;
    while (k < text.length && (text[k] === " " || text[k] === "\t")) k++;
    let end = k;
    const q = text[k] === '"' || text[k] === "'" ? text[k] : null;
    if (q) {
      end = text.indexOf(q, k + 1);
      if (end < 0 || end - k > 512) continue;
      end++;
    } else {
      while (end < text.length && end - k < 512 && !/[\s,;]/.test(text[end])) end++;
    }
    if (secretValue(text.slice(k, end))) return "secret-assignment";
  }
  for (const m of text.matchAll(SECRET_FLAG_RE)) if (secretValue(m[1] ?? "")) return "secret-flag";
  return null;
}

function secretKind(text: string): string | null {
  for (const p of TOKEN_SECRET_PATTERNS) if (secretRegExp(p).test(text)) return p.kind;
  return valueSecretKind(text);
}

function machinePaths(ctx: ScreenContext): string[] {
  const out = new Set<string>();
  for (const p of [ctx.homeDir ?? homedir(), ctx.agentDir, ctx.toplevel]) {
    if (!p || p === "/" || p.length < 4) continue;
    out.add(p);
    out.add(realpathOr(p));
  }
  return [...out];
}

/** Screen one text field. */
export function screenText(raw: string, ctx: ScreenContext): ScreenResult {
  if (typeof raw !== "string") return { ok: false, reason: "not a string" };
  if (raw.length > FIELD_CAPS.text * 2) return { ok: false, reason: "field too long" };
  const text = normalizeForScreen(raw);
  for (const re of INJECTION_MARKERS) if (re.test(text)) return { ok: false, reason: "prompt-injection marker" };
  const secret = secretKind(text);
  if (secret) return { ok: false, reason: `secret (${secret})` };
  for (const p of machinePaths(ctx)) if (text.includes(p)) return { ok: false, reason: "machine-specific absolute path" };
  if (scanner) {
    const s = scanner(text);
    if (s.high) return { ok: false, reason: `content scanner: ${s.kinds.join(", ")}` };
  }
  return { ok: true };
}

/** Screen several named fields; first failure wins and names the field. */
export function screenFields(fields: Array<[string, string | undefined]>, ctx: ScreenContext): ScreenResult {
  for (const [name, value] of fields) {
    if (value === undefined) continue;
    const r = screenText(value, ctx);
    if (!r.ok) return { ok: false, reason: `${name}: ${r.reason}` };
  }
  return { ok: true };
}
