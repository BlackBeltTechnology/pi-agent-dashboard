/**
 * Text-free emitter guard + pinned serialization (add-session-step-table, spec "Text-free invariant").
 *
 * Every field of a row is validated against a closed kind: integer, bool, enum, hash, ISO time or
 * short id/token. Anything else (a long non-enum string, a path, a command) FAILS LOUDLY — it is
 * never truncated and the row is never written. Key order is fixed by the field list, so output
 * is byte-stable.
 */
import { EPISODE_FIELDS, STEP_FIELDS } from "./types.js";

type Check = (v: unknown) => boolean;

const int: Check = (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const bool: Check = (v) => typeof v === "boolean";
const nullable = (c: Check): Check => (v) => v === null || c(v);
const oneOf = (...vals: string[]): Check => (v) => typeof v === "string" && vals.includes(v);
const token = (max: number): Check => (v) => typeof v === "string" && v.length <= max && /^[A-Za-z0-9_.:@+-]+$/.test(v);
/** model ids may carry one provider slash (`anthropic/claude-opus-5:medium`); never a path. */
const modelToken: Check = (v) => typeof v === "string" && v.length <= 64 && /^[A-Za-z0-9_.:@+-]+(\/[A-Za-z0-9_.:@+-]+)?$/.test(v);
const hash16: Check = (v) => typeof v === "string" && /^[0-9a-f]{16}$/.test(v);
const iso: Check = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z?$/.test(v) && v.length <= 32;

const KB = oneOf("kb-first", "grep-first", "n/a");
const LABEL = oneOf("direct", "log-reread", "behavioural", "none");
const DOCTRINE = oneOf("pre-pipefail-fix", "post-pipefail-fix");
const CONTEXT = oneOf("pre-context-manager", "post-context-manager");

const COMMON = {
  featureSchemaVersion: int,
  labelSource: LABEL,
  model: modelToken,
  startedAt: iso,
  project: token(48),
  harnessArm: nullable(token(120)),
  doctrineEra: DOCTRINE,
  contextEra: CONTEXT,
  extractorVersion: token(40),
  sessionId: token(64),
  episodeIndex: int,
  kbBeforeGrep: KB,
};

export const STEP_CHECKS: Record<(typeof STEP_FIELDS)[number], Check> = {
  ...COMMON,
  stepIndex: int,
  tool: token(64),
  argKind: token(40),
  pathKey: nullable(hash16),
  stepsSinceEpisodeStart: int,
  priorErrorsInEpisode: int,
  repeatPathReadCount: int,
  thinkingChars: int,
  isTestInvocation: bool,
  is_error: nullable(bool),
  unpaired: bool,
  errorFieldPresent: bool,
  verdictObservable: bool,
  testVerdict: nullable(oneOf("red", "green", "unobservable")),
  pipeShape: nullable(oneOf("none", "tee", "grep", "tail", "head", "other")),
};

export const EPISODE_CHECKS: Record<(typeof EPISODE_FIELDS)[number], Check> = {
  ...COMMON,
  outcome: oneOf("red-green", "red-only", "green-only", "unobservable", "no-signal"),
  testInvocationCount: int,
  stepCount: int,
  unobservableCount: int,
  maxRepeatPathReadCount: int,
};

export class TextFreeViolation extends Error {}

function serialize(row: Record<string, unknown>, fields: readonly string[], checks: Record<string, Check>): string {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const v = row[f];
    if (!(f in row) || v === undefined || !checks[f](v)) {
      throw new TextFreeViolation(`step-table: field "${f}" holds a value outside its closed kind (${describe(v)}); row not written`);
    }
    out[f] = v;
  }
  for (const k of Object.keys(row)) {
    if (!fields.includes(k)) throw new TextFreeViolation(`step-table: unpinned field "${k}" on a row; row not written`);
  }
  return JSON.stringify(out);
}

// Never echo the offending value: it may be the very text the guard exists to keep out.
function describe(v: unknown): string {
  return v === undefined ? "undefined" : typeof v === "string" ? `string(${v.length})` : typeof v;
}

export const serializeStep = (row: object): string => serialize(row as Record<string, unknown>, STEP_FIELDS, STEP_CHECKS);
export const serializeEpisode = (row: object): string => serialize(row as Record<string, unknown>, EPISODE_FIELDS, EPISODE_CHECKS);
