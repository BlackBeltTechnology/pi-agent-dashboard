// Forked from pi-blackhole v0.5.20 tests/vcc-support/load-session.ts (MIT, © 2026 k0valik).
// @ts-nocheck -- ported upstream test; pi 1.8 / vitest 4 typings are stricter than upstream's pinned pi 1.6.1 (see FORK.md "Test port")
import { readFileSync } from "node:fs";
import type { Message } from "@earendil-works/pi-ai";
import { buildSessionContext } from "@earendil-works/pi-coding-agent";

export interface LoadedSession {
  messageCount: number;
  skippedCount: number;
  messages: Message[];
}

/** JSONL session file → entries (malformed lines skipped, like pi's `loadEntriesFromFile`,
 * which is not exported from the package root). */
const loadEntriesFromFile = (file: string): Array<{ type?: string }> => {
  const entries: Array<{ type?: string }> = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      entries.push(JSON.parse(line));
    } catch {
      // skip malformed line
    }
  }
  return entries;
};

export const loadSessionMessages = (file: string): LoadedSession => {
  const entries = loadEntriesFromFile(file);
  const sessionEntries = entries.filter((entry) => entry.type !== "header");
  const context = buildSessionContext(sessionEntries as any);
  const messages = (context.messages as any[]).filter(
    (msg): msg is Message => msg && typeof msg.role === "string" && "content" in msg,
  );
  return {
    messageCount: messages.length,
    skippedCount: context.messages.length - messages.length,
    messages,
  };
};
