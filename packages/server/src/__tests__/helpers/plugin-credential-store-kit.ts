/**
 * Shared fixtures of `plugin-credential-store.test.ts` and its `plugin-credential-store.budget.test.ts` sibling:
 * the store directory/file under the per-file HOME, a keyed test codec (fixed 32-byte key, no keychain), the
 * pre-change `createPluginCredentialStore(pluginId, filePath)` call shape and a record of an exact JSON size.
 *
 * See change: migrate-budget-assertions (B-srv-83/87; design D3).
 */
import os from "node:os";
import path from "node:path";
import { createEnvelopeCodec } from "../../auth/credential-envelope.js";
import { createPluginCredentialStore as createStoreWithOptions } from "../../auth/plugin-credential-store.js";
import { KEY_1 } from "./credential-key-kit.js";

export const DIR = path.join(os.homedir(), ".pi", "agent");
export const FILE = path.join(DIR, "plugin-credentials.json");

export const keyedCodec = (key: Buffer) => createEnvelopeCodec("plugin-credentials", () => ({ ok: true, key }));

/** The pre-change call shape, over a test codec, so the existing suite keeps its text. */
export const createPluginCredentialStore = (pluginId: string, filePath: string = FILE) =>
  createStoreWithOptions(pluginId, { codec: keyedCodec(KEY_1), path: filePath });

/** A record whose JSON serialization is exactly `bytes` long. */
export function recordOfBytes(bytes: number): Record<string, unknown> {
  const overhead = JSON.stringify({ p: "" }).length;
  return { p: "x".repeat(bytes - overhead) };
}
