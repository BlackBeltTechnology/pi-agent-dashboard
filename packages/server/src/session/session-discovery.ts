/**
 * Standalone session discovery — lists pi sessions for a given cwd
 * without requiring @earendil-works/pi-coding-agent.
 * Reads session JSONL files from ~/.pi/agent/sessions/<encoded-cwd>/.
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import { piSessionDirForCwd } from "@blackbelt-technology/pi-dashboard-shared/dashboard-paths.js";
import { readJsonlHeaderSync } from "./jsonl-header-reader.js";

export interface DiscoveredSession {
  id: string;
  cwd: string;
  name?: string;
  startedAt: number;
  modifiedAt: number;
  firstMessage?: string;
  sessionFile: string;
  sessionDir: string;
}

/**
 * Discover all sessions for a given cwd by reading JSONL files from disk.
 * Returns sessions sorted by modified time (newest first).
 */
export function discoverSessionsForCwd(cwd: string): DiscoveredSession[] {
  const dir = piSessionDirForCwd(cwd, { piSessionsDir: loadConfig().piSessionsDir });

  if (!existsSync(dir)) return [];

  const sessions: DiscoveredSession[] = [];

  try {
    const files = readdirSync(dir).filter((f) => f.endsWith(".jsonl"));

    for (const file of files) {
      const filePath = join(dir, file);
      try {
        const stat = statSync(filePath);
        const header = readJsonlHeaderSync(filePath);
        if (!header) continue;

        sessions.push({
          id: header.id,
          cwd: header.cwd || cwd,
          name: header.name,
          startedAt: new Date(header.timestamp).getTime(),
          modifiedAt: stat.mtimeMs,
          firstMessage: header.firstMessage,
          sessionFile: filePath,
          sessionDir: dir,
        });
      } catch {
        // Skip unreadable files
      }
    }
  } catch {
    return [];
  }

  // Sort by modified time, newest first
  sessions.sort((a, b) => b.modifiedAt - a.modifiedAt);
  return sessions;
}
