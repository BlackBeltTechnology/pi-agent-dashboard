/**
 * Pure feature detectors for the step table (add-session-step-table): shell command
 * parsing, the test-invocation detector, verdict parsing, kb-equivalence, argKind, pathKey.
 *
 * Nothing here emits text: every export returns a bool / enum / hash / internal token.
 * `logPath` is an INTERNAL token (used to match a later re-read of the same log) and is
 * never written to a row. No raw session-line parsing happens here.
 */
import { createHash } from "node:crypto";
import path from "node:path";
import type { PipeShape, ToolCall } from "./types.js";

// ---------------------------------------------------------------------------
// Shell splitting
// ---------------------------------------------------------------------------

export interface ShellSegment {
  text: string;
  /** operator that precedes this segment ("" for the first) */
  opBefore: string;
  /** operator that follows it ("" for the last) */
  opAfter: string;
}

/** Drop heredoc bodies: `cat <<'EOF' … EOF` content must never be read as commands. */
export function stripHeredocs(cmd: string): string {
  const lines = cmd.split("\n");
  const out: string[] = [];
  let delim: string | undefined;
  for (const line of lines) {
    if (delim !== undefined) {
      if (line.trim() === delim) delim = undefined;
      continue;
    }
    out.push(line);
    const m = line.match(/<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/);
    if (m) delim = m[2];
  }
  return out.join("\n");
}

/**
 * Split a command line on top-level `&& || ; | |& &` and newlines, honouring quotes,
 * `$( … )` / backtick substitutions and redirect ampersands (`2>&1`, `&>`).
 */
export function splitShell(raw: string): ShellSegment[] {
  const cmd = stripHeredocs(raw);
  const segs: ShellSegment[] = [];
  let cur = "";
  let op = "";
  let quote: "'" | '"' | undefined;
  let depth = 0; // $( … ) nesting
  let backtick = false;
  const push = (nextOp: string) => {
    const text = cur.trim();
    if (text) {
      segs.push({ text, opBefore: op, opAfter: nextOp });
      op = nextOp;
    } else if (segs.length > 0 && nextOp) {
      // operator after an empty segment (e.g. `a ;; b`, trailing `;`): extend the previous op
      segs[segs.length - 1].opAfter ||= nextOp;
      op = nextOp;
    } else op = nextOp;
    cur = "";
  };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    const n = cmd[i + 1];
    if (quote) {
      cur += c;
      if (c === "\\" && quote === '"' && n !== undefined) cur += cmd[++i];
      else if (c === quote) quote = undefined;
      continue;
    }
    if (c === "\\" && n !== undefined) {
      cur += c + cmd[++i];
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      cur += c;
      continue;
    }
    if (c === "`") {
      backtick = !backtick;
      cur += c;
      continue;
    }
    if (c === "$" && n === "(") {
      depth++;
      cur += "$(";
      i++;
      continue;
    }
    if (depth > 0) {
      if (c === "(") depth++;
      else if (c === ")") depth--;
      cur += c;
      continue;
    }
    if (backtick) {
      cur += c;
      continue;
    }
    if (c === "#" && (cur === "" || /\s/.test(cur[cur.length - 1]))) {
      // an unquoted comment runs to the end of the line: `# deferred; npm test` executes nothing
      while (i + 1 < cmd.length && cmd[i + 1] !== "\n") i++;
      continue;
    }
    if (c === "&" && n === "&") { push("&&"); i++; continue; }
    if (c === "|" && n === "|") { push("||"); i++; continue; }
    if (c === "|" && n === "&") { push("|"); i++; continue; }
    if (c === "|") { push("|"); continue; }
    if (c === ";") { push(";"); continue; }
    if (c === "\n") { push("\n"); continue; }
    if (c === "(") { push(op); continue; } // subshell open: inner commands stay separate segments
    if (c === ")") { push(""); continue; }
    if (c === "&") {
      const prev = cur[cur.length - 1];
      if (prev === ">" || prev === "<" || n === ">") { cur += c; continue; } // 2>&1, &>
      push("&");
      continue;
    }
    cur += c;
  }
  push("");
  return segs;
}

/** Whitespace tokenizer that keeps quoted strings and `$( … )` substitutions whole. */
export function tokenize(seg: string): string[] {
  const toks: string[] = [];
  let cur = "";
  let quote: "'" | '"' | undefined;
  let depth = 0;
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    const n = seg[i + 1];
    if (quote) {
      cur += c;
      if (c === "\\" && quote === '"' && n !== undefined) cur += seg[++i];
      else if (c === quote) quote = undefined;
      continue;
    }
    if (c === "\\" && n !== undefined) { cur += c + seg[++i]; continue; }
    if (c === "'" || c === '"') { quote = c; cur += c; continue; }
    if (c === "$" && n === "(") { depth++; cur += "$("; i++; continue; }
    if (depth > 0) {
      if (c === "(") depth++;
      else if (c === ")") depth--;
      cur += c;
      continue;
    }
    if (/\s/.test(c)) {
      if (cur) { toks.push(cur); cur = ""; }
      continue;
    }
    cur += c;
  }
  if (cur) toks.push(cur);
  return toks;
}

const ENV_ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/;
const COMMAND_PREFIX = new Set(["env", "time", "command", "exec", "nohup"]);

/** Tokens of the command at the segment's command position (env assignments + prefixes stripped). */
export function commandTokens(seg: string): string[] {
  const toks = tokenize(seg);
  let i = 0;
  for (;;) {
    while (i < toks.length && ENV_ASSIGN.test(toks[i])) i++;
    if (i < toks.length && COMMAND_PREFIX.has(toks[i])) {
      i++;
      while (i < toks.length && (toks[i].startsWith("-") || ENV_ASSIGN.test(toks[i]))) i++;
      continue;
    }
    break;
  }
  return toks.slice(i);
}

const base = (t: string | undefined): string => (t ? path.posix.basename(t.replace(/^['"]|['"]$/g, "")) : "");

// ---------------------------------------------------------------------------
// Test-invocation detector — command-segment position only
// ---------------------------------------------------------------------------

/**
 * ACCEPTED RUNNERS / WRAPPERS — an explicit list (spec: "enumerated, not implied").
 * `node`, `tsx`, `pnpm dlx`, `bun test`, `node --test` and `yarn` are deliberately NOT here:
 * `node scripts/*.mjs` is ubiquitous non-test usage in this repo. A corpus using an unlisted
 * runner is visibly under-counted (the report prints this list). npm-script indirection:
 * the LITERAL invoked command is matched (`npm run quality:changed` is not a test run even
 * though its body contains `npm test`). Known limitation: `node --test` / `bun test` unlisted.
 */
export const TEST_RUNNERS = ["vitest", "playwright test"] as const;
export const TEST_WRAPPERS = ["npx", "pnpm", "pnpm exec"] as const;
export const TEST_NPM_FORMS = ["npm test", "npm run test", "npm run test:*", "pnpm test", "pnpm run test", "pnpm run test:*"] as const;

const SCRIPT_TEST = /^test(:[\w:.-]+)?$/;
const FLAGS_WITH_VALUE = new Set(["--filter", "-F", "-C", "--dir", "--prefix", "-p", "--package", "-w", "--workspace"]);

function skipFlags(t: string[], i: number): number {
  while (i < t.length && t[i].startsWith("-")) i += FLAGS_WITH_VALUE.has(t[i]) ? 2 : 1;
  return i;
}

function runnerAt(t: string[], i: number): boolean {
  const h = base(t[i]);
  if (h === "vitest") return true;
  return h === "playwright" && t[i + 1] === "test";
}

/** Does this command-position token list start a test run? */
export function isTestCommand(t: string[]): boolean {
  const head = base(t[0]);
  if (!head) return false;
  if (head === "npm" || head === "pnpm") {
    let i = skipFlags(t, 1);
    if (t[i] === "test" || t[i] === "t") return true;
    if (t[i] === "run" || t[i] === "run-script") {
      i = skipFlags(t, i + 1);
      return SCRIPT_TEST.test(t[i] ?? "");
    }
    if (head === "pnpm") {
      if (t[i] === "exec") i = skipFlags(t, i + 1);
      return runnerAt(t, i);
    }
    return false;
  }
  if (head === "npx") return runnerAt(t, skipFlags(t, 1));
  return runnerAt(t, 0);
}

export interface TestAnalysis {
  isTest: boolean;
  pipeShape: PipeShape;
  pipefail: boolean;
  /** Some downstream pipeline stage may drop lines (grep/head/tail/other): a green needs a self-contained summary. */
  filtered: boolean;
  /** The command's exit status reflects the test run (no severing pipe, no masking `||`/`;`, no foreign `&&` neighbours). */
  exitReliable: boolean;
  /** INTERNAL: file the run's output was written to (tee / redirect). Never emitted. */
  logPath?: string;
}

const PIPEFAIL_ON = /\bset\s+(?:[-+][A-Za-z]+\s+)*-[A-Za-z]*o\s+pipefail\b|\bbash\s+(?:-\S+\s+)*-o\s+pipefail\b/;
const PIPEFAIL_OFF = /\bset\s+(?:[-+][A-Za-z]+\s+)*\+[A-Za-z]*o\s+pipefail\b/;
const STAGE_SHAPE: Record<string, PipeShape> = { tee: "tee", grep: "grep", egrep: "grep", fgrep: "grep", rg: "grep", tail: "tail", head: "head" };
/** Commands that may precede / follow the test in an `&&` chain without owning its exit status. */
const HARMLESS_BEFORE = new Set(["cd", "set", "export", "source", ".", "true", ":", "unset", "alias"]);
const HARMLESS_AFTER = new Set(["echo", "printf", "true", ":"]);

function logPathOf(segs: ShellSegment[], k: number): string | undefined {
  // stages that follow the test in the same pipeline: `| tee [-a] <file>`
  for (let j = k + 1; j < segs.length && segs[j].opBefore === "|"; j++) {
    const t = commandTokens(segs[j].text);
    if (base(t[0]) === "tee") {
      const arg = t.slice(1).find((x) => !x.startsWith("-"));
      if (arg) return arg.replace(/^['"]|['"]$/g, "");
    }
  }
  // redirect on the test segment itself: `> file`, `>> file`, `&> file`
  const m = segs[k].text.match(/(?:^|\s)(?:\d?>>?|&>>?)\s*([^\s&|;<>()]+)/g);
  if (m) {
    for (const hit of m) {
      const f = hit.replace(/^\s*(?:\d?>>?|&>>?)\s*/, "").replace(/^['"]|['"]$/g, "");
      if (f && f !== "/dev/null" && !/^\d$/.test(f)) return f;
    }
  }
  return undefined;
}

/** Analyse one shell command string. `null` when no command segment starts a test run. */
export function analyzeTestCommand(cmd: string): TestAnalysis | null {
  const segs = splitShell(cmd);
  const k = segs.findIndex((s) => isTestCommand(commandTokens(s.text)));
  if (k < 0) return null;

  // Effective pipefail: the LAST enable/disable before the test wins (`set +o pipefail` undoes it).
  let pipefail = false;
  for (const s of segs.slice(0, k + 1)) {
    if (PIPEFAIL_OFF.test(s.text)) pipefail = false;
    else if (PIPEFAIL_ON.test(s.text)) pipefail = true;
  }
  let pipeShape: PipeShape = "none";
  if (segs[k].opAfter === "|") {
    const next = commandTokens(segs[k + 1]?.text ?? "");
    pipeShape = STAGE_SHAPE[base(next[0])] ?? "other";
  }

  // Walk past the rest of the test's pipeline, noting any stage that can drop lines.
  let j = k;
  let filtered = false;
  while (j + 1 < segs.length && segs[j].opAfter === "|") {
    j++;
    const head = base(commandTokens(segs[j].text)[0]);
    if (head !== "tee" && head !== "cat") filtered = true;
  }
  const severed = j > k && !pipefail;
  let masked = segs[j].opAfter === "&"; // a backgrounded run: the exit status is not the test's
  for (let m = j; m + 1 < segs.length && !masked; m++) {
    const op = segs[m].opAfter;
    if (op === "||" || op === ";" || op === "\n" || op === "&") masked = true;
  }
  // `false && npm test` / `npm run build && npm test` / `npm test && false`: a foreign command in the
  // `&&` chain can own a non-zero exit status the test never produced.
  let foreignBefore = false;
  for (let i = k - 1; i >= 0 && segs[i].opAfter === "&&"; i--) {
    const t = commandTokens(segs[i].text);
    if (t.length > 0 && !HARMLESS_BEFORE.has(base(t[0]))) foreignBefore = true;
  }
  const foreignAfter = segs.slice(j + 1).some((s) => !HARMLESS_AFTER.has(base(commandTokens(s.text)[0])));
  return {
    isTest: true,
    pipeShape,
    pipefail,
    filtered,
    exitReliable: !severed && !masked && !foreignBefore && !foreignAfter,
    logPath: logPathOf(segs, k),
  };
}

/** Shell-executing tools and the argument that carries the command (`command`/`code` only). */
export function shellCommandOf(call: ToolCall): string | undefined {
  const name = call.name;
  const a = (call.arguments ?? {}) as Record<string, unknown>;
  if (name === "bash" || name === "Bash") return typeof a.command === "string" ? a.command : undefined;
  if (name === "ctx_execute" || name === "ctx_execute_file") {
    const lang = typeof a.language === "string" ? a.language : "";
    if (["shell", "sh", "bash", "zsh"].includes(lang)) return typeof a.code === "string" ? a.code : undefined;
  }
  return undefined;
}

/**
 * The CONTAMINATED planning detector, kept only to reproduce the 5.2x inflation (task 7.4):
 * it matches runner words anywhere in the SERIALIZED arguments object.
 */
export function contaminatedIsTest(call: ToolCall): boolean {
  let s = "";
  try {
    s = JSON.stringify(call.arguments ?? {});
  } catch {
    return false;
  }
  return /\b(npm (run )?test|vitest|playwright test)\b/.test(s);
}

// ---------------------------------------------------------------------------
// Verdicts
// ---------------------------------------------------------------------------

/**
 * Read a verdict from a runner SUMMARY line (vitest `Tests  1 failed | 5 passed`,
 * playwright `2 failed`/`3 passed`). Absence of failure output is never evidence of success.
 */
export function summaryVerdict(text: string, opts: { requireVitestLine?: boolean } = {}): "red" | "green" | null {
  let failed = 0;
  let passed = 0;
  let vitestLine = false;
  for (const line of text.split("\n")) {
    const l = line.replace(/\x1b\[[0-9;]*m/g, "");
    const vitest = /^\s*(Tests?|Test Files)\s/.test(l);
    if (!(vitest || /^\s*\d+\s+(failed|passed|flaky|skipped)\b/i.test(l))) continue;
    if (vitest) vitestLine = true;
    const f = l.match(/(\d+)\s+failed\b/i);
    const p = l.match(/(\d+)\s+passed\b/i);
    if (f) failed += Number(f[1]);
    if (p) passed += Number(p[1]);
  }
  if (failed > 0) return "red";
  // A grep-filtered playwright run can show `5 passed` while a hidden `1 failed` line was dropped:
  // when output was grep-filtered, a green needs the vitest `Tests` line that carries both counts.
  if (passed > 0 && (!opts.requireVitestLine || vitestLine)) return "green";
  return null;
}

// ---------------------------------------------------------------------------
// kb-equivalence, grep detection
// ---------------------------------------------------------------------------

/**
 * kb-equivalent (design Decision 10): any `kb_*`; `context_search` with scope absent / "docs" /
 * an array holding "docs"; `context_get` with scope absent / "docs". "Absent => docs" is the
 * kernel's PHASE-QUALIFIED default; if a later phase widens it, revise this and bump the version.
 */
export function isKbEquivalent(call: ToolCall): boolean {
  if (call.name.startsWith("kb_")) return true;
  const a = (call.arguments ?? {}) as Record<string, unknown>;
  if (call.name === "context_search") {
    const s = a.scope;
    if (s === undefined) return true;
    if (typeof s === "string") return s === "docs";
    return Array.isArray(s) && s.includes("docs");
  }
  if (call.name === "context_get") return a.scope === undefined || a.scope === "docs";
  return false;
}

const GREP_HEADS = new Set(["rg", "grep", "egrep", "fgrep"]);

/** A `rg`/`grep` SEARCH: a segment whose command is grep that does not filter an upstream pipe. */
export function isGrepInvocation(call: ToolCall): boolean {
  const cmd = shellCommandOf(call);
  if (cmd === undefined) return false;
  return splitShell(cmd).some((s) => {
    if (s.opBefore === "|") return false; // `… | grep X` filters output, it is not a code search
    const t = commandTokens(s.text);
    return GREP_HEADS.has(base(t[0])) || (base(t[0]) === "git" && t[1] === "grep");
  });
}

// ---------------------------------------------------------------------------
// argKind, pathKey
// ---------------------------------------------------------------------------

const BASH_VERBS = new Set([
  "git", "npm", "npx", "pnpm", "node", "tsx", "rg", "grep", "egrep", "fgrep", "find", "ls", "cat", "head", "tail", "sed", "awk",
  "wc", "sort", "jq", "curl", "docker", "gh", "openspec", "kb", "mkdir", "rm", "cp", "mv", "touch", "chmod", "python", "python3",
  "vitest", "playwright", "tee", "diff", "pwd", "echo", "test", "kill", "ps", "lsof", "sleep", "tar", "unzip", "open", "make",
  "bash", "sh", "xargs", "which", "ctx", "tsc", "biome",
]);
const TRIVIAL_HEADS = new Set(["cd", "set", "export", "source", ".", "true", ":", "unset", "alias"]);

const FILE_TOOLS = new Set(["read", "write", "edit", "multiedit"]);
export const isFileTool = (name: string): boolean => FILE_TOOLS.has(name.toLowerCase());
export const isReadTool = (name: string): boolean => name.toLowerCase() === "read";

export function targetPath(call: ToolCall): string | undefined {
  if (!isFileTool(call.name)) return undefined;
  const a = (call.arguments ?? {}) as Record<string, unknown>;
  for (const k of ["path", "file_path", "filePath", "file"]) if (typeof a[k] === "string") return a[k] as string;
  return undefined;
}

function pathKind(p: string | undefined): string {
  if (!p) return "none";
  if (/(^|\/)__tests__\/|\.(test|spec)\.[a-z]+$/.test(p)) return "test";
  if (/\.(md|mdx|txt)$/.test(p)) return "doc";
  if (/\.(json|ya?ml|toml|ini)$/.test(p)) return "config";
  if (/\.(tsx?|jsx?|mjs|cjs|py|sh|css|html)$/.test(p)) return "src";
  return "other";
}

/** Coarse, enumerated argument class. Never free text. */
export function argKindOf(call: ToolCall, isTest: boolean): string {
  const cmd = shellCommandOf(call);
  if (cmd !== undefined) {
    if (isTest) return "bash:test";
    for (const s of splitShell(cmd)) {
      const h = base(commandTokens(s.text)[0]);
      if (!h || TRIVIAL_HEADS.has(h)) continue;
      return `bash:${BASH_VERBS.has(h) ? h : "other"}`;
    }
    return "bash:other";
  }
  if (isFileTool(call.name)) return `${call.name.toLowerCase()}:${pathKind(targetPath(call))}`;
  if (call.name.startsWith("kb_")) return "kb";
  if (call.name.startsWith("context_")) return "context";
  if (call.name === "web_search" || call.name === "fetch_content") return "web";
  return "other";
}

/** Normalize a target path: repo-relative (worktree prefix folded into the repo), else absolute. */
export function normalizePath(p: string, cwd: string, repoRoot: string): string {
  const abs = path.posix.resolve(cwd || "/", p);
  const root = repoRoot.replace(/\/+$/, "");
  const wt = abs.match(new RegExp(`^${escapeRe(root)}/\\.worktrees/[^/]+(/.*)?$`));
  if (wt) return wt[1] ? wt[1].slice(1) : "";
  if (abs === root) return "";
  if (abs.startsWith(`${root}/`)) return abs.slice(root.length + 1);
  return abs;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Stable 16-hex hash of the normalized path. NOT anonymisation (brute-forceable by design). */
export function pathKeyOf(p: string | undefined, cwd: string, repoRoot: string): string | null {
  if (!p) return null;
  return createHash("sha256").update(`path:${normalizePath(p, cwd, repoRoot)}`).digest("hex").slice(0, 16);
}
