# DOX — packages/context-manager/src/__tests__

Vitest for the kernel. Harnesses in `helpers/` (own `AGENTS.md`). See change: context-manager-kernel.

| File | Purpose |
|------|---------|
| `agent-session.contract.test.ts` | Self-test of `helpers/agent-session.ts` on pi's real SDK. One prompt with kb-extension loaded, no network (fetch spy); resume from a persisted session file restores the transcript; a reload issued mid-stream is deferred until idle while a direct `session.reload()` throws. Task 2.2. |
| `fake-pi.test.ts` | Self-test of `helpers/fake-pi.ts`. kb-extension alone reproduces doctrine-hook E18 first-contact; before_agent_start chaining + `forceSystemPrompt`; tool_result replace semantics incl. `structuredContent` clearing; tool_call block/throw; nested `parentToolCallId` passthrough; `getAllTools` `sourceInfo`; `registerTool` in `session_start`; `/reload`; unmodelled pi API fails loudly. Task 2.1. |
