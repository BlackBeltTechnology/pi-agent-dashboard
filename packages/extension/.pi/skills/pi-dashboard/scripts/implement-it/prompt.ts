/**
 * Read the child prompt byte-for-byte (no shell interpolation, no added or
 * stripped newline) and optionally delete the file right after the read.
 * See change: implement-it.
 */

import { randomBytes } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";

export function readPrompt(file: string, opts: { delete?: boolean } = {}): string {
  const text = readFileSync(file, "utf8");
  if (opts.delete) unlinkSync(file);
  return text;
}

/**
 * Create an empty owner-only (0600) prompt file unique to this dispatch, so two
 * orchestrators dispatching the same change never share or delete each other's text.
 */
export function newPromptFile(dir: string, change: string): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, `prompt-${change}-${randomBytes(8).toString("hex")}.txt`);
  closeSync(openSync(file, "wx", 0o600));
  return file;
}
