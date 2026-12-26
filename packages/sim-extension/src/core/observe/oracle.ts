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

/** Index after the `)` closing the `$(` at `i` (quotes respected); the end of the text when unclosed. */
function substitutionEnd(s: string, i: number): number {
  // Quoted text and escapes are one match, so a parenthesis inside them doesn't count.
  const part = /\\[\s\S]|'[^']*'|"(?:[^"\\]|\\[\s\S])*"|[()]/g;
  part.lastIndex = i + 1;
  let depth = 0;
  for (let m = part.exec(s); m; m = part.exec(s)) {
    if (m[0] === "(") depth++;
    else if (m[0] === ")" && --depth === 0) return part.lastIndex;
  }
  return s.length;
}

/** Split on unquoted `;` `&&` `||` `|` outside `$(…)` (keeps `2>&1` intact). */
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
    if (two === "$(") {
      const end = substitutionEnd(cmd, i);
      cur += cmd.slice(i, end);
      i = end - 1;
      continue;
    }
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

interface Token {
  text: string;
  /** The first `<` / `>` is unquoted, so the token can be a redirection. */
  angle: boolean;
}

/** Shell-ish tokenizer: quotes removed, whitespace splits, `$(…)` stays one piece. */
function shellTokens(s: string): Token[] {
  const out: Token[] = [];
  let cur = "";
  let has = false;
  let angle: boolean | undefined;
  let q: string | null = null;
  const add = (c: string, quoted: boolean) => {
    cur += c;
    has = true;
    if (angle === undefined && (c === "<" || c === ">")) angle = !quoted;
  };
  const flush = () => {
    if (has) out.push({ text: cur, angle: angle === true });
    cur = "";
    has = false;
    angle = undefined;
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === q) q = null;
      else if (c === "\\" && q === '"' && i + 1 < s.length) add(s[++i], true);
      else add(c, true);
      continue;
    }
    if (c === "'" || c === '"') {
      q = c;
      has = true;
      continue;
    }
    if (c === "\\" && i + 1 < s.length) {
      add(s[++i], true);
      continue;
    }
    if (c === "$" && s[i + 1] === "(") {
      const end = substitutionEnd(s, i);
      cur += s.slice(i, end);
      has = true;
      i = end - 1;
      continue;
    }
    if (/\s/.test(c)) flush();
    else add(c, false);
  }
  flush();
  return out;
}

const ENV_ASSIGN = /^([A-Za-z_][A-Za-z0-9_]*)=/;
const REDIR_ONLY = /^(?:\d*|&)(?:>>?|<)$/; // `>`, `2>`, `>>`, `<`, `&>`
const REDIR_ATTACHED = /^(?:\d*|&)(?:>>?|<)\S+$/; // `>file`, `2>/dev/null`, `2>&1`

interface Command {
  tokens: string[];
  /** Leading `NAME=value` assignments, by name. */
  env: Map<string, string>;
}

/** One pipeline stage: its leading env assignments and its tokens without top-level redirections. */
function parseStage(stage: string): Command {
  const toks = shellTokens(stage);
  const env = new Map<string, string>();
  let i = 0;
  for (let m = ENV_ASSIGN.exec(toks[i]?.text ?? ""); m; m = ENV_ASSIGN.exec(toks[++i]?.text ?? "")) env.set(m[1], toks[i].text);
  const tokens: string[] = [];
  for (; i < toks.length; i++) {
    const { text, angle } = toks[i];
    if (angle && REDIR_ONLY.test(text)) i++; // skip its target
    else if (!angle || !REDIR_ATTACHED.test(text)) tokens.push(text);
  }
  return { tokens, env };
}

const commandTokens = (stage: string): string[] => parseStage(stage).tokens;

function stageMatches(stage: string, pat: Command): boolean {
  const cmd = parseStage(stage);
  for (const [name, assignment] of pat.env) if (cmd.env.get(name) !== assignment) return false;
  const toks = cmd.tokens;
  const wild = pat.tokens[pat.tokens.length - 1] === "*";
  const head = wild ? pat.tokens.slice(0, -1) : pat.tokens;
  return (wild ? toks.length >= head.length : toks.length === head.length) && head.every((t, i) => toks[i] === t);
}

/** The commands of a pattern joined by `&&`, or null for a shape that is never matched (`;`, `||`, `|`, `cd`). */
function patternCommands(pattern: string): Command[] | null {
  const pieces = splitOps(pattern);
  if (!pieces.length || pieces.some((p, i) => p.op !== (i === pieces.length - 1 ? "end" : "&&"))) return null;
  const cmds = pieces.map((p) => parseStage(p.text));
  return cmds.some((c) => !c.tokens.length || c.tokens[0] === "cd") ? null : cmds;
}

interface Segment {
  stages: string[];
  op: Op;
}

/** First segment `si` where the commands start, joined by `&&`; only the last may sit in a pipeline (stage `st`). */
function findCommands(segments: Segment[], pats: Command[]): { si: number; st: number } {
  const n = pats.length;
  for (let si = 0; si + n <= segments.length; si++) {
    const joined = pats.slice(0, -1).every((p, k) => {
      const seg = segments[si + k];
      return seg.op === "&&" && seg.stages.length === 1 && stageMatches(seg.stages[0], p);
    });
    const st = joined ? segments[si + n - 1].stages.findIndex((s) => stageMatches(s, pats[n - 1])) : -1;
    if (st >= 0) return { si, st };
  }
  return { si: -1, st: -1 };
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
  const segments: Segment[] = [];
  let stages: string[] = [];
  for (const p of pieces) {
    stages.push(p.text);
    if (p.op !== "|") {
      segments.push({ stages, op: p.op });
      stages = [];
    }
  }
  const pats = patternCommands(pattern);
  if (!pats) return { kind: "no-match" };
  const n = pats.length;
  const { si, st } = findCommands(segments, pats);
  if (si < 0) return { kind: "no-match" };
  const ei = si + n - 1;
  for (let i = ei; i < segments.length - 1; i++) {
    if (segments[i].op === ";" || segments[i].op === "||") return { kind: "ignored", reason: "a ; or || follows the oracle" };
  }
  if (!ok && ei < segments.length - 1) return { kind: "ignored", reason: "the failure may be of a following command" };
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
  if (st < segments[ei].stages.length - 1 && !pipefail) return { kind: "ignored", reason: "piped without set -o pipefail" };
  if (cdSeen && !ok) return { kind: "ignored", reason: "a failing run after cd may be the cd" };
  if (!insideProject(dir)) return { kind: "ignored", reason: "ran outside the project" };
  return { kind: "run", ok };
}
