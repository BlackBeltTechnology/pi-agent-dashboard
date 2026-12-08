/**
 * Read the child prompt byte-for-byte (no shell interpolation, no added or
 * stripped newline) and optionally delete the file right after the read.
 * See change: implement-it.
 */
import { readFileSync, unlinkSync } from "node:fs";

export function readPrompt(file: string, opts: { delete?: boolean } = {}): string {
  const text = readFileSync(file, "utf8");
  if (opts.delete) unlinkSync(file);
  return text;
}
