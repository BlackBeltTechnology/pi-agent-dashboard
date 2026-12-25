# btw-seed.ts — index

Pure seed serializer + request sizing for the side thread. `serializeSeed(projectedMessages)`, `unfinishedTailStart`, `buildBtwRequest` (system prompt + seed + thread + question; drops OLDEST seed units until chars/4 ≤ window − min(maxTokens, 8192, floor(window / 2)); `thread_too_long` when the thread alone does not fit), `answerReserveTokens`, `requestBoundTokens`, `BTW_SYSTEM_PROMPT`. See change: add-btw-side-thread.
