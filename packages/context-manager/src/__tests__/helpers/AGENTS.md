# DOX — packages/context-manager/src/__tests__/helpers

Test harnesses shared by the kernel suites. See change: context-manager-kernel.

| File | Purpose |
|------|---------|
| `agent-session.ts` | Real-`AgentSession` contract harness. `startHarness({extensionFactories, script, tools?, persist?, projectFiles?})` → `Harness` (`run`, `reload`, `resume`, `requests`, `activeTools`, `toolResults`, `dispose`, `cleanup`). pi `createAgentSession` + `DefaultResourceLoader` + pi-ai `fauxProvider` stub model, no network. `reload()` waits for idle first: pi >= 1.5.1 refuses reload while streaming/compacting. Re-exports `fauxAssistantMessage`, `fauxToolCall`. Shape from `agent-teams-plugin` `harness/faux-child.ts`. Task 2.2. |
| `fake-pi.ts` | Multi-extension fake-pi runner. `createFakePi({extensions, cwd})` loads factories in the given order (`bothOrders` for both orders; `fromPiFactory` wraps a real factory). Composes `before_agent_start` (shared mutable `systemPromptOptions`, `forceSystemPrompt` chaining), `tool_call` (first block wins, throw propagates), `tool_result` (pi 1.8 field-wise replace, throw recorded). `getAllTools()` with `sourceInfo`, `registerTool` in `session_start`, `reload()`, commands. Unmodelled `pi.*` throws. Semantics copied from pi `ExtensionRunner`. Task 2.1. |
