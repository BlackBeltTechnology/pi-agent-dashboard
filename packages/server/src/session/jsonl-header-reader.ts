/**
 * Shared bounded-chunk reader for the session header of a `.jsonl` transcript.
 *
 * Extracts `{ id, cwd, name, firstMessage, timestamp }` by reading the file in
 * 64 KB chunks and stopping as soon as both the `session` header and the first
 * user message are found, so a multi-megabyte transcript costs one chunk read
 * instead of a full `readFileSync`. Used by session discovery and the cold-start
 * scanner (previously two duplicated full-file implementations).
 *
 * See change: chunked-jsonl-header-scan.
 */
import { closeSync, openSync, readSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";
import { condenseForFirstMessage } from "@blackbelt-technology/pi-dashboard-shared/skill-block-parser.js";

export interface JsonlHeader {
  id: string;
  cwd: string;
  name?: string;
  firstMessage?: string;
  timestamp: string;
}

export interface ReadJsonlHeaderOptions {
  /** Bytes per `readSync` call. Default 64 KB. Test hook for forcing chunk boundaries — production callers omit it. */
  chunkSize?: number;
}

const DEFAULT_CHUNK_SIZE = 64 * 1024;

interface HeaderScan {
  header: SessionEntry | null;
  name?: string;
  firstMessage?: string;
}

interface SessionEntry {
  id: string;
  cwd?: string;
  timestamp?: string;
}

/** Loose shape of one parsed JSONL line (only the fields this reader inspects). */
interface LineEntry extends Partial<SessionEntry> {
  type?: string;
  name?: string;
  message?: { role?: string; content?: unknown };
}

/** First non-empty text of a user message's `content` (string or text parts), condensed. */
function firstUserText(content: unknown): string | undefined {
  if (typeof content === "string") return condenseForFirstMessage(content, 200);
  if (!Array.isArray(content)) return undefined;
  for (const part of content) {
    if (part?.type === "text" && part.text) return condenseForFirstMessage(part.text, 200);
  }
  return undefined;
}

/**
 * Fold one JSONL line into `scan`. Returns true once both the `session` header
 * and the first user message are known. Malformed lines are skipped.
 * Skill invocations are stored as a `<skill name=...>...</skill>\n\nargs`
 * envelope longer than the 200-char budget; `condenseForFirstMessage` returns the
 * condensed slash form. See change: render-skill-invocations-collapsibly.
 */
function applyLine(scan: HeaderScan, line: string): boolean {
  if (!line.trim()) return false;
  // One boundary for parse AND extraction: a malformed entry (bad JSON, or e.g. non-string
  // `text` content that makes the skill-block parser throw) costs only its own line.
  try {
    const entry = JSON.parse(line) as LineEntry | null;
    if (entry?.type === "session" && entry.id) scan.header = entry as SessionEntry;
    if (entry?.type === "session_info" && entry.name) scan.name = entry.name;
    if (!scan.firstMessage && entry?.type === "message" && entry.message?.role === "user") {
      scan.firstMessage = firstUserText(entry.message.content);
    }
  } catch {
    return false;
  }
  return !!(scan.header && scan.firstMessage);
}

/**
 * Split `chunk` on `\n`, folding each completed line (prefixed by any `leftover`
 * fragments) into `scan`; the unterminated tail is pushed onto `leftover`.
 * Returns true once the scan is complete.
 */
function consumeChunk(scan: HeaderScan, leftover: string[], chunk: string): boolean {
  let start = 0;
  for (let nl = chunk.indexOf("\n"); nl !== -1; nl = chunk.indexOf("\n", start)) {
    leftover.push(chunk.slice(start, nl));
    const line = leftover.join("");
    leftover.length = 0;
    start = nl + 1;
    if (applyLine(scan, line)) return true;
  }
  if (start < chunk.length) leftover.push(chunk.slice(start));
  return false;
}

/**
 * Read the header + first user message of a JSONL transcript.
 * Returns `null` when the file is unreadable or has no `session` header.
 * Malformed lines are skipped. The fd is closed on every exit path.
 */
export function readJsonlHeaderSync(filePath: string, opts: ReadJsonlHeaderOptions = {}): JsonlHeader | null {
  const chunkSize = Number.isInteger(opts.chunkSize) && (opts.chunkSize as number) > 0 ? (opts.chunkSize as number) : DEFAULT_CHUNK_SIZE;
  let fd: number | null = null;
  try {
    fd = openSync(filePath, "r");
    const scan: HeaderScan = { header: null };
    const buf = Buffer.allocUnsafe(chunkSize);
    const decoder = new StringDecoder("utf8");
    // Fragments of the current unterminated line; joined only on `\n` so a very
    // long line is scanned once per chunk (O(N)), never re-concatenated per chunk.
    const leftover: string[] = [];
    let done = false;

    while (!done) {
      const bytesRead = readSync(fd, buf, 0, chunkSize, null);
      if (bytesRead === 0) break;
      done = consumeChunk(scan, leftover, decoder.write(buf.subarray(0, bytesRead)));
    }

    if (!done) {
      // EOF: flush the decoder and parse a final line with no trailing newline.
      leftover.push(decoder.end());
      applyLine(scan, leftover.join(""));
    }

    const { header, name, firstMessage } = scan;
    if (!header) return null;
    return {
      id: header.id,
      cwd: header.cwd ?? "",
      name,
      firstMessage,
      timestamp: header.timestamp ?? new Date().toISOString(),
    };
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        /* ignore close failure */
      }
    }
  }
}
