/**
 * Pure helpers for the `browser` tool: session naming, argv building, version
 * floor, hints and redaction. No I/O, no pi imports (tests call these directly).
 *
 * See change: add-dashboard-browser-tool.
 */

import { createHash } from "node:crypto";
import path from "node:path";

/** Lowest agent-browser CLI the tool runs against; pinned to SKILL.md `verifiedAgainstCli` by a test. */
export const BROWSER_CLI_FLOOR = "0.41.2";
export const INSTALL_HINT = "npm install -g agent-browser && agent-browser install";

const START_ERRORS = ["Daemon failed to start", "Daemon process exited during startup", "Daemon version mismatch"];
const CLOSE_VERBS = new Set(["close", "quit", "exit"]);
const MAX_PID = 4_194_304 * 8;

type Version = [number, number, number];

/** `pi-` + first 10 hex of SHA-256(session id): short (unix socket limit), stable across reload. */
export function sessionName(sessionId: string): string {
  return `pi-${createHash("sha256").update(sessionId).digest("hex").slice(0, 10)}`;
}

export function redactTickets(text: string): string {
  return text.replace(/ticket=[^\s&"'#]+/g, "ticket=***");
}

export function compareVersions(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) {
    const d = (a[i] as number) - (b[i] as number);
    if (d !== 0) return d;
  }
  return 0;
}

export function parseVersion(output: string): Version | undefined {
  const m = output.match(/(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined;
}

const FLOOR_VERSION = parseVersion(BROWSER_CLI_FLOOR) as Version;

export interface VersionVerdict {
  /** Refusal text; the call must not run. */
  error?: string;
  /** One-time warning (bypass in effect). */
  warning?: string;
}

/** Decide on a probed `--version` output against the floor; `bypass` = PI_BROWSER_ALLOW_OLD_CLI=1. */
export function judgeVersion(output: string, bypass: boolean): VersionVerdict {
  const v = parseVersion(output);
  if (v && compareVersions(v, FLOOR_VERSION) >= 0) return {};
  const what = v ? `agent-browser ${v.join(".")} is older than the required ${BROWSER_CLI_FLOOR}` : "cannot determine agent-browser version";
  if (bypass) return { warning: `warning: ${what}; continuing (PI_BROWSER_ALLOW_OLD_CLI=1)` };
  const tail = v ? ` (or set PI_BROWSER_ALLOW_OLD_CLI=1 to run anyway).` : ".";
  return { error: `${what} (need >= ${BROWSER_CLI_FLOOR}). Upgrade: ${INSTALL_HINT}${tail}` };
}

export type ParsedCommand =
  | {
      ok: true;
      /** argv handed to the CLI (own sessions get `--session <name>` first). */
      argv: string[];
      /** Effective session name. */
      session: string;
      /** True when `session` is the tool's own `pi-<hash>` name. */
      own: boolean;
      /** Lower-cased verb: first argv entry left after dropping every `--session` entry. */
      verb: string;
      /** argv entries without `--session` entries (verb first). */
      rest: string[];
    }
  | { ok: false; error: string };

type SessionScan = { rest: string[]; explicit?: string; trailing?: true };

/** Drop every `--session X` / `--session=X` entry; remember the last explicit name. */
function scanSession(tokens: string[]): SessionScan {
  const rest: string[] = [];
  let explicit: string | undefined;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i] as string;
    if (t === "--session") {
      if (i + 1 >= tokens.length) return { rest, trailing: true };
      explicit = tokens[i + 1] as string;
      i++;
    } else if (t.startsWith("--session=")) {
      explicit = t.slice("--session=".length);
    } else {
      rest.push(t);
    }
  }
  return { rest, explicit };
}

const sessionAdvice = (own: string): string => `Omit --session (this pi session already has its own browser, ${own}) or pass a unique name such as \`--session ${own}-task\`.`;

/**
 * Parse a split command into the CLI argv. Detection works on parsed argv
 * entries only, never on substrings, so `eval "… --session x …"` is untouched.
 */
export function buildArgv(tokens: string[], ownName: string): ParsedCommand {
  const scan = scanSession(tokens);
  if (scan.trailing) return { ok: false, error: `\`--session\` needs a name. ${sessionAdvice(ownName)}` };
  const { rest, explicit } = scan;
  if (explicit === "" || explicit === "default") {
    return { ok: false, error: `\`--session ${explicit || '""'}\` is refused: it is the shared daemon every pi session would fight over. ${sessionAdvice(ownName)}` };
  }
  const verb = (rest[0] ?? "").toLowerCase();
  if (CLOSE_VERBS.has(verb) && rest.slice(1).some((t) => t === "--all" || t.startsWith("--all="))) {
    return { ok: false, error: `\`${verb} --all\` is refused: it would close the browser of every pi session. Use \`close\` to close this session's browser (${ownName}).` };
  }
  if (explicit !== undefined) return { ok: true, argv: [...tokens], session: explicit, own: explicit === ownName, verb, rest };
  return { ok: true, argv: ["--session", ownName, ...tokens], session: ownName, own: true, verb, rest };
}

export function isConnectCommand(parsed: Extract<ParsedCommand, { ok: true }>): boolean {
  return parsed.verb === "connect" || parsed.rest.some((t) => t === "--cdp" || t.startsWith("--cdp="));
}

/** The first `file://` argv entry of `open|goto|navigate|tab new`, else undefined. */
export function fileTargetOf(parsed: Extract<ParsedCommand, { ok: true }>): string | undefined {
  const isTabNew = parsed.verb === "tab" && parsed.rest[1]?.toLowerCase() === "new";
  const navigates = parsed.verb === "open" || parsed.verb === "goto" || parsed.verb === "navigate";
  if (!navigates && !isTabNew) return undefined;
  return parsed.rest.slice(isTabNew ? 2 : 1).find((t) => /^file:\/\//i.test(t));
}

/** `file://<path>` → local path, or undefined for malformed percent-encoding. */
export function fileUrlToPath(url: string): string | undefined {
  let p = url.slice("file://".length);
  if (/^localhost\//i.test(p)) p = p.slice("localhost".length);
  p = p.replace(/[?#].*$/, "");
  try {
    return decodeURIComponent(p);
  } catch {
    return undefined;
  }
}

export function isStartError(text: string): boolean {
  return START_ERRORS.some((s) => text.includes(s));
}

/** Guarded pid parse: a liveness probe on pid 0 or -1 would signal a process group, so only plain positive safe integers count. */
export function parsePid(raw: string | undefined): number | undefined {
  const t = raw?.trim();
  if (t === undefined || !/^\d+$/.test(t)) return undefined;
  const n = Number(t);
  return Number.isSafeInteger(n) && n > 0 && n <= MAX_PID ? n : undefined;
}

export function mimeFor(file: string): string {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  return ext === ".webp" ? "image/webp" : "image/png";
}

/** Relay hints derived from parsed argv and output text only. */
export function hintsFor(parsed: Extract<ParsedCommand, { ok: true }>, text: string): string[] {
  const hints: string[] = [];
  const relayConnect = parsed.verb === "connect" && parsed.rest.some((t) => t.includes("/ws/browser-cdp/"));
  if (relayConnect && /\b403\b/.test(text)) {
    hints.push("The relay ticket is single-use and expires after 60 s. Call `browser_connect` again for a fresh URL and run `connect` immediately.");
  }
  const denied = text.match(/Denied by dashboard relay policy:\s*([\w.]+)/);
  if (denied) hints.push(`${denied[1]} is blocked by design on the dashboard relay; do not retry with another browser or route around it.`);
  return hints;
}
