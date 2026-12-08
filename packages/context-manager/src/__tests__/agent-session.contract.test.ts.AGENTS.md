# agent-session.contract.test.ts — index

Self-test of `helpers/agent-session.ts` on pi's real SDK. One prompt with kb-extension loaded, no network (fetch spy); resume from a persisted session file restores the transcript; a reload issued mid-stream is deferred until idle while a direct `session.reload()` throws. Task 2.2.
