

`CloseWorktreeDialog` via `LazyCloseWorktreeDialog` (Suspense) — off the entry chunk. See change: redesign-composer-session-strip.
`describeFailure(item)` exported: `cwd_invalid` → "already gone", else `resolveServerMessage({code})` (so `cwd_unknown` / `cwd-admission-unavailable` show localized text). See change: core-cwd-admission.

Constant / same-origin navigation sink carries a `client-sinks: allow — <reason>` annotation. See change: harden-client-sinks.
Refused `cwd_unknown` removal refreshes the list; a row now `exists: false` turns into a prune row and its dialog says the folder is gone.
