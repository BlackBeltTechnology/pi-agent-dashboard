/**
 * Oracle run classification (design D7): does a later `bash` run of an oracle
 * pattern decide the prediction? Conservative: any shape where the exit status
 * may not reflect the oracle is IGNORED (no outcome beats a wrong one).
 */
import path from "node:path";

export type OracleVerdict = { kind: "no-match" } | { kind: "ignored"; reason: string } | { kind: "run"; ok: boolean };

type Op = ";" | "&&" | "||" | "|" | "end";

interface Piece {
  text: string;
  /** Operator FOLLOWING this piece. */
  op: Op;
}

/** Split on unquoted `;` `&&` `||` `|` (keeps `2>&1` intact). */
function splitOps(cmd: string): Piece[] {
  const out: Piece[] = [];
  let cur = "";
  let q: string | null = null;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (q) {
      cur += c;
      if (c === q) q = null;
      else if (c === "\\" && q === '"' && i + 1 < cmd.length) cur += cmd[++i];
      continue;
    }
    if (c === "'" || c === '"') {
      q = c;
      cur += c;
      continue;
    }
    if (c === "\\" && i + 1 < cmd.length) {
      cur += c + cmd[++i];
      continue;
    }
    const two = cmd.slice(i, i + 2);
    if (two === "&&" || two === "||") {
      out.push({ text: cur, op: two });
      cur = "";
      i++;
      continue;
    }
    if (c === ";" || c === "\n") {
      out.push({ text: cur, op: ";" });
      cur = "";
      continue;
    }
    if (c === "|" && cmd[i - 1] !== ">") {
      out.push({ text: cur, op: "|" });
      cur = "";
      continue;
    }
    cur += c;
  }
  out.push({ text: cur, op: "end" });
  return out.filter((p, i, a) => p.text.trim() || i < a.length - 1);
}

/** Shell-ish tokenizer: quotes removed, whitespace splits. */
export function shellTokens(s: string): string[] {
  const out: string[] = [];
  let cur = "";
  let has = false;
  let q: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === q) q = null;
      else if (c === "\\" && q === '"' && i + 1 < s.length) cur += s[++i];
      else cur += c;
      continue;
    }
    if (c === "'" || c === '"') {
      q = c;
      has = true;
      continue;
    }
    if (c === "\\" && i + 1 < s.length) {
      cur += s[++i];
      has = true;
      continue;
    }
    if (/\s/.test(c)) {
      if (has || cur) out.push(cur);
      cur = "";
      has = false;
      continue;
    }
    cur += c;
    has = true;
  }
  if (has || cur) out.push(cur);
  return out;
}

const ENV_ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/;
const REDIR_ONLY = /^(?:\d*|&)(?:>>?|<)(?:&\d+)?$/; // `>`, `2>`, `>>`, `<`, `&>`, `2>&1`
const REDIR_ATTACHED = /^(?:\d*|&)(?:>>?|<)\S+$/; // `>file`, `2>/dev/null`, `2>&1`

/** Stage tokens minus leading env assignments and every redirection. */
export function commandTokens(stage: string): string[] {
  const toks = shellTokens(stage);
  const out: string[] = [];
  let leading = true;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (leading && ENV_ASSIGN.test(t)) continue;
    leading = false;
    if (REDIR_ONLY.test(t) && !/&\d+$/.test(t)) {
      i++; // skip its target
      continue;
    }
    if (REDIR_ATTACHED.test(t) || /^\d*>&\d+$/.test(t)) continue;
    out.push(t);
  }
  return out;
}

export function stageMatches(stage: string, pattern: string): boolean {
  const pat = shellTokens(pattern);
  const toks = commandTokens(stage);
  if (!pat.length) return false;
  if (pat[pat.length - 1] === "*") {
    const head = pat.slice(0, -1);
    return toks.length >= head.length && head.every((t, i) => toks[i] === t);
  }
  return toks.length === pat.length && pat.every((t, i) => toks[i] === t);
}

const isSetup = (toks: string[]): boolean =>
  toks.length > 0 && (toks[0] === "set" || toks[0] === "export" || toks.every((t) => ENV_ASSIGN.test(t)));

/**
 * Classify one bash run. `insideProject(dir)` says whether the run's directory
 * (session cwd, then each `cd`) is inside a toplevel of the attempt's project.
 */
export function classifyOracleRun(
  command: string,
  ok: boolean,
  pattern: string,
  sessionCwd: string,
  insideProject: (dir: string) => boolean,
): OracleVerdict {
  const pieces = splitOps(command);
  // Group into segments (split by ; && ||), each a list of pipeline stages.
  const segments: Array<{ stages: string[]; op: Op }> = [];
  let stages: string[] = [];
  for (const p of pieces) {
    stages.push(p.text);
    if (p.op !== "|") {
      segments.push({ stages, op: p.op });
      stages = [];
    }
  }
  let si = -1;
  let st = -1;
  for (let i = 0; i < segments.length && si < 0; i++) {
    const j = segments[i].stages.findIndex((s) => stageMatches(s, pattern));
    if (j >= 0) {
      si = i;
      st = j;
    }
  }
  if (si < 0) return { kind: "no-match" };
  for (let i = si; i < segments.length - 1; i++) {
    if (segments[i].op === ";" || segments[i].op === "||") return { kind: "ignored", reason: "a ; or || follows the oracle" };
  }
  let pipefail = false;
  let dir = sessionCwd;
  let cdSeen = false;
  for (let i = 0; i < si; i++) {
    const seg = segments[i];
    if (seg.stages.length !== 1) return { kind: "ignored", reason: "a pipeline precedes the oracle" };
    const toks = commandTokens(seg.stages[0]);
    if (toks[0] === "cd" && toks.length <= 2) {
      if (seg.op !== "&&") return { kind: "ignored", reason: "cd not joined by &&" };
      dir = path.resolve(dir, toks[1] ?? "~");
      cdSeen = true;
      continue;
    }
    if (!isSetup(toks) || (seg.op !== ";" && seg.op !== "&&"))
      return { kind: "ignored", reason: "a non-setup command precedes the oracle" };
    if (toks[0] === "set" && toks.includes("pipefail")) pipefail = true;
  }
  if (st < segments[si].stages.length - 1 && !pipefail) return { kind: "ignored", reason: "piped without set -o pipefail" };
  if (cdSeen && !ok) return { kind: "ignored", reason: "a failing run after cd may be the cd" };
  if (!insideProject(dir)) return { kind: "ignored", reason: "ran outside the project" };
  return { kind: "run", ok };
}
