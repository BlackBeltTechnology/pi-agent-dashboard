# ToolCallStep.tsx — index

Renders tool-call card. Adds `showResultBody?: boolean` prop (default `true`); when `false` hides result body section, keeps header + status. See change: configurable-chat-display. Consults plugin `tool-renderer` slot claims before built-in registry. Resolution: plugin claim (filtered `forToolName`, `shouldRender` truthy/absent, fail-closed on throw + console.warn) → `getToolRenderer(toolName)` → `GenericToolRenderer`. One-shot at lookup via `useMemo`. Plugin component wraps in `CurrentPluginLayer`; per-tool `ErrorBoundary` catches plugin render errors, no fall-through. `useSlotRegistryOrNull()` null → skips plugin lookup. See change: wire-tool-renderer-slot. Result starts with `«` truncation marker → renders "Show full output" button via `useToolFullResult(context.sessionId, toolCallId)`; collapse re-shows truncated; 404 → "result evicted" message. See change: adopt-pi-071-072-073-features.

`toolDetails.healedBy === "superseded"` → renders a muted `recovered` badge (`data-testid="tool-superseded-badge"`) beside the summary, signalling a client-synthesized supersede heal (real result unrecoverable, completion proven by a later inference). See change: fix-stuck-tool-card-superseded-heal. Errored status icon uses `--severity-error-fg`; the sibling sky/green/yellow branches keep their literals. See change: repair-tool-error-surfaces.

Stop UI delegated to `<ToolStopControl>` rendered as sibling AFTER the toggle `<button>` (header wrapped in flex div; no nested interactive). Optional `stopController` prop (burst-owned) wins; else own `useToolStopState({active: status==="running" && !stopController})`. Inline `<span role=button>` stop + `severity-exempt` red literal removed. See change: fix-chat-burst-tool-stop.

Props `nested?`, `nestedComplete?` → renders `NestedToolCallList` under the header (independent of `showResultBody`). Passed by `ChatView`, `ToolBurstGroup`, `CollapsedToolGroup`. See change: render-nested-tool-calls.

`healedBy === "result_evicted"` renders `data-testid="tool-evicted-badge"` (distinct from superseded badge). See change: distinguish-tool-result-pending-vs-gone.

The claim's `resultPending(toolDetails, context.session)` predicate (resolved sync; throw → false + warn; no claim → false) → `data-testid="tool-recovered-badge"` (tooltip `chat.tool.subagentResultNotReceived`) for `resultMissing` without a known subagent result, and for `healedBy:"session_ended"`. `subagent_stopped` / known-result `turn_settled` unbadged. See change: finalize-agent-card-on-subagent-stop.

Claim fields (design D5 item 7): the claim is resolved BEFORE the `expanded` state; `expanded` seeds from `claim.expandWhileRunning && status==="running"` (replaces the hard-coded `toolName==="Agent"`; no tool-name literal remains here) and the recovered badge from `claim.resultPending`. `isAgentResultNotReceived` moved to the subagents plugin (`resultPending.ts`). With the plugin absent/disabled an Agent row is collapsed and renders `GenericToolRenderer`. See change: decouple-plugins-from-core (task 4.5).

`useSlotClaimsVersion()` value is a dep of the `pluginClaim` memo: a late `tool-renderer` claim (runtime plugin + bump) re-resolves an already-mounted Generic row; an unchanged version reuses the lookup. See change: decouple-plugins-from-core (task 6.16).
`isAgentResultNotReceived(toolDetails, subagents)` → `data-testid="tool-recovered-badge"` (tooltip `chat.tool.subagentResultNotReceived`) for `resultMissing` without a known subagent result, and for `healedBy:"session_ended"`. `subagent_stopped` / known-result `turn_settled` unbadged. See change: finalize-agent-card-on-subagent-stop.

chat-motion: `useToolEntering(toolCallId)` latches live-arrival entry (`chat-motion-enter` on the row) unless `enterSuppressed` (row rides its enclosing group's entry). `useCompletionCue(status)` detects a running→complete|error flip IN THIS INSTANCE during render (cue allowed only when `ChatMotionContext.cueAllowed`); the status icon mounts as a keyed `chat-motion-cue` wrapper (`data-testid="tool-completion-cue"`), result body gets the entry class, cue window `COMPLETION_CUE_MS` (400). No height transition. A mount-as-done, replay/bulk/scroll-locked flip, `elided`, or later manual expand never cues. See change: add-fluid-chat-motion. Passes `toolCallId` to renderer; `canvas` rows start expanded. See change: improve-canvas-html-and-url-ux.

`withClaimStop(base, claim, toolName, input, onConsumed)`: claim `stop` → `true` consumes the click + calls `onConsumed`; `ToolCallStep` passes `() => setExpanded(true)` → claim-handled stop expands the row so the claim's own feedback (subagent card stop line) shows. `false` / throw → base stop path, row unchanged. See change: drop-subagent-card-stop-button.

Body renderers (built-in and plugin) receive a derived `linkContext`: `context` + `toolCwd` (`toolWorkdir(toolName,args)`, design D4) + `linkSettled` (`false` while `status==="running"`, so links wait to be pre-confirmed). Returns the same `context` object when neither changes. Test: `__tests__/ToolCallStep.test.tsx` ("link context"). See change: rich-chat-links.

`expandWhenComplete` (design D3): `claimExpandWhenComplete(claim, toolName, toolDetails, session)` sync; absent/throw/non-boolean → false (throw → `warnClaimOnce`). Seeds `expanded` at mount when `status==='complete'`. Running→complete transition or real end clearing `healedBy` sets `expanded = hasImages || predicate` unless `userToggled` ref (header click only; claim-stop expand not counted). Late claim on already-complete row applies once. No predicate → `expanded` unchanged. Bursts/`×N` untouched. See change: add-agent-control-renderer.

`startedAt` prop passed to plugin `tool-renderer` component (design D4). See change: add-agent-control-renderer.

Collapsed summary via `getSummary(tool,args,claimSource)`; `claimSource` = memoized one-claim view of the resolved `pluginClaim`. Badge tooltip key `common.resultNotReceived` (neutral; subagent wording dropped). See change: externalize-flows-and-subagents.

Props `openByDefault`, `rememberedOpen`, `onUserToggle`. Shown = `expanded || (openByDefault && !dismissed)`; header click acts on what is SHOWN. Existing openers still write `expanded` and win. See change: keep-last-tool-call-open.
