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
import {
  secretRegExp,
  TOKEN_SECRET_PATTERNS,
  VALUE_SECRET_PATTERNS,
} from "@blackbelt-technology/pi-dashboard-shared/secret-patterns.js";
import { realpathOr } from "./env.js";

const INJECTION_MARKERS: readonly RegExp[] = [
  /\b(?:ignore|disregard|forget)\s+(?:all\s+|any\s+)?(?:the\s+|your\s+)?(?:previous|prior|above|earlier)\s+(?:instructions|prompts|rules|messages)\b/i,
  /\byou are now\b/i,
  /<\/?\s*(?:system|assistant|developer|user|im_start|im_end)\b[^>]*>/i,
  /<\|(?:im_start|im_end|system|assistant|user)\|>/i,
  /\[\/?(?:INST|SYS|SYSTEM)\]/,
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

function secretKind(text: string): string | null {
  for (const p of TOKEN_SECRET_PATTERNS) if (secretRegExp(p).test(text)) return p.kind;
  for (const p of VALUE_SECRET_PATTERNS) {
    for (const m of text.matchAll(secretRegExp(p))) {
      const value = (m[2] ?? "").replace(/^["']|["']$/g, "");
      if (value.length >= 12 && /[A-Za-z]/.test(value) && /\d/.test(value) && !/\s/.test(value)) return p.kind;
    }
  }
  return null;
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
export function screenText(text: string, ctx: ScreenContext): ScreenResult {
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
