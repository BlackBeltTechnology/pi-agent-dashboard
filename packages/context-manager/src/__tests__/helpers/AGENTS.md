# DOX — packages/context-manager/src/__tests__/helpers

Test harnesses shared by the kernel suites. See change: context-manager-kernel.

| File | Purpose |
|------|---------|
| `agent-session.ts` | Real-`AgentSession` contract harness. `startHarness({extensionFactories, script, tools?, persist?, projectFiles?, extensionPaths?})` → `Harness` (`run`, `reload`, `resume`, `requests`, `activeTools`, `toolResults`, `dispose`, `cleanup`). pi `createAgentSession` + `DefaultResourceLoader` + pi-ai `fauxProvider` stub model, no network. `reload()` waits for idle first: pi >= 1.5.1 refuses reload while streaming/compacting. `projectFiles` creates parent dirs; `extensionPaths` = pi `additionalExtensionPaths` (disk extensions, real path `sourceInfo`). Re-exports `fauxAssistantMessage`, `fauxToolCall`. Shape from `agent-teams-plugin` `harness/faux-child.ts`. Task 2.2; `projectFiles` dirs + `extensionPaths` added in task 3.4. |
| `fake-pi.ts` | Multi-extension fake-pi runner. `createFakePi({extensions, cwd})` loads factories in the given order (`bothOrders` for both orders; `fromPiFactory` wraps a real factory). Composes `before_agent_start` (shared mutable `systemPromptOptions`, `forceSystemPrompt` chaining), `tool_call` (first block wins, throw propagates), `tool_result` (pi 1.8 field-wise replace, throw recorded). `getAllTools()` with `sourceInfo`, `registerTool` in `session_start`, `reload()`, commands. Unmodelled `pi.*` throws. Semantics copied from pi `ExtensionRunner`. Task 2.1. |
| `old-package.ts` | `writeOldPackage(root, dir, packageName, toolName)` writes an on-disk fixture (`package.json` name + extension file registering one tool) for `extensionPaths`, so the tool carries a real path identity. Tasks 3.4, 3.5. |
