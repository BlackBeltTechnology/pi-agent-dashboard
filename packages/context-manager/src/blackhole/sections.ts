// Forked from pi-blackhole v0.5.20 src/sections.ts (MIT, © 2026 k0valik).
/**
 * Pi-vcc section types.
 *
 * Upstream: https://github.com/sting8k/pi-vcc (src/sections.ts)
 * Unmodified.
 */

export interface SectionData {
  sessionGoal: string[];
  outstandingContext: string[];
  filesAndChanges: string[];
  commits: string[];
  userPreferences: string[];
  userDecisions: string[];
  briefTranscript: string;
}
