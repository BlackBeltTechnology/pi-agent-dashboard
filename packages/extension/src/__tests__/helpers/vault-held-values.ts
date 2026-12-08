/**
 * Held-values fixture for the vault redaction suites: `entries`/`version` are live bindings reset per test by
 * `setupHeldValues()`'s hook; `state` is the masker's `getState`, `hold` registers a secret. Shared by
 * `vault-redaction.test.ts` and its budget sibling.
 *
 * See change: migrate-budget-assertions (B-ext-19).
 */
import { beforeEach } from "vitest";

export let entries: Array<{ name: string; value: string }>;
export let version: number;
export const state = () => ({ version, entries });
export const hold = (name: string, value: string) => { entries.push({ name, value }); version++; };

/** Call once at module level of a test file. */
export function setupHeldValues(): void {
  beforeEach(() => {
    entries = [];
    version = 0;
  });
}
