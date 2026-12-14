/**
 * Trust core — the source export (`exports["./trust-core.js"]`) the dashboard server imports under jiti
 * so its approval dialog shows exactly what `openspec-pipeline exec` would run (design D1). Re-exports
 * only; no logic of its own, so the CLI and the server can never disagree.
 *
 * - `resolveConfigIn(cwd, opts?)` — config resolved bounded to the checkout (`cwd` or its enclosing git root).
 * - `describeTrusted(resolved)` — the `key = value` lines the hash covers.
 * - `findMainRootAsync(cwd, opts?)` — async git common-dir lookup, 5 s, rejects `GitUnavailableError`
 *   (`code === "git_unavailable"`); never falls back to `cwd`.
 * - `isTrusted` / `recordTrust` (atomic, async) / `trustFilePath` / `trustKey` / `loadTrust` — the trust store.
 * See change: dashboard-grant-pipeline-trust (D1, D9).
 */
export { ConfigError, type Resolved, resolveConfigIn } from "./config.ts";
export {
  describeTrusted,
  findMainRootAsync,
  GitUnavailableError,
  isTrusted,
  loadTrust,
  recordTrust,
  trustFilePath,
  trustKey,
} from "./trust.ts";
