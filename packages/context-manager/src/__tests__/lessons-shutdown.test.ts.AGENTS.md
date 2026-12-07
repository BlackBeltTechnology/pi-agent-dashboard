# lessons-shutdown.test.ts — index

Shutdown (X2): `session_shutdown` → `release(owner)`, aborts reindex wait, `closeDb` no hold acked before handler resolves (< 2 s), no `shutdown()`, other session's `kb_search` served, wal gone; wedged statement (4 s, `KB_QUERY_TIMEOUT_MS=3000`) → handler < 2.5 s, one `lessons.db close not acknowledged`, second session searches OK. Task 8.4. See change: context-manager-kernel. B4: active → lessons search → refusal → shutdown still releases and closes `lessons.db` (no hold). See change: context-manager-kernel (review B4).
