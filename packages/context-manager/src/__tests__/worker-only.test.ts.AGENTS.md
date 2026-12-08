# worker-only.test.ts — index

Worker-only kernel retrieval (E42): `KB_QUERY_WORKER=0` and a `workerUrl` that fails to load: every scope `failed` with tagged `kb: retrieval unavailable (query worker <reason>)` (condensed + json), `context_get` lessons/docs-neighbours return the line untagged, session-thread `SqliteFtsStore.prototype.search` never called; `kb_search` then falls back in-process with one warning. Task 9.9f. See change: context-manager-kernel.
