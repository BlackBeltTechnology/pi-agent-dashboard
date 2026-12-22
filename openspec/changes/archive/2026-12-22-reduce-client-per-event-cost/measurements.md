# Measurements

## Method

- Isolated server (temporary `HOME`) and Vite dev build, headless Chromium, macOS.
- 12 synthetic sessions, each opened with 1800 replayed events, injected over the WebSocket. One selected session streams growing text snapshots, about 240 events/s.
- Commits are counted by a React DevTools hook that walks changed fibers (same data as the Profiler). Two separate 30 s windows: one counts commits, one measures CPU with the counter off.
- Base is `f2b0d108d`. Dev builds are slower than production: compare the columns, not the absolute values. One run per cell unless stated.

## Baseline (1.1) and result (6.2)

| 30 s of streamed text | Base | Change |
|---|---|---|
| Events sent | 7192 | 6992 |
| Animation frames | 651 | 2421 |
| `App` renders | 649 | 1741 |
| `SessionList` renders | 649 | 7 |
| `SessionCard` renders (12 cards) | 7788 | 84 |
| `GoalChip` renders (session-event consumer, 2 mounted) | 14396 | 3488 |
| `ServerSelector` renders (sidebar header) | 649 | 0 |
| Main-thread script time | 28.5 s | 25.9 s |

- The 7 `SessionList` renders are the 5 s label clock (D6): 30 s / 5 s, plus the window edge. None comes from the text stream.
- `GoalChip` renders twice per event on base (two mounted chips) and twice per `App` flush on the change: one store notification per session per frame.
- The main thread is saturated in both runs, so script time barely moves. The gain is throughput: about 3.7 times as many frames (22 to 81 per second) for the same stream. The remaining time is the chat transcript, which this change does not touch.
- Two earlier runs gave the same picture (`SessionList` 844 and 677 on base, 7 and 6 on the change).

## Heap after garbage collection

| End of stream | Base | Change |
|---|---|---|
| `message_end`, `turn_end`, `agent_end` in one burst (as pi sends them) | 57.6 MB | 56.0 MB |
| The same events spaced 100-300 ms | 57.9 MB | 58.7 MB |
| `message_end` only, nothing after it | 58.2 MB | 104.0 MB |

The last row is a real difference. A heap snapshot shows React's alternate fiber of a plugin consumer holding the event array from before the collapse (14 366 text snapshots of up to 3 KB, an extreme message). It is one array per consumer, freed at the next event or render. Base re-renders consumers all the time, which hides it.

## Browser check (6.3)

Same scripted session on both versions:

| Check | Base | Change |
|---|---|---|
| Goal badge appears on the first goal status, no other traffic | no | yes |
| Flows section appears on the first flow event | yes | yes |
| Subagent card in chat | yes | yes |
| Pending question shown | yes | yes |
| Elapsed label advances in 12 s without traffic | no | yes |
| Chat text identical after reload | yes | yes |
| Flow row present after a reload served from the replay cache | no | no |

The last row is an existing gap, not caused by this change: the test server answers the delta subscribe with no events, and the cached events are not published to the plugin store.

## Audit: chat and content views (4.4)

| Read | Result |
|---|---|
| `useSessionPluginState` callers (subagents plugin, via `useSessionSubagents`) | Safe: unconditional |
| `useSessionInteractiveRequests` callers (`BrowserPaneTab`; `SessionCard` and `FolderStatusCapsule` via `useHasWidgetBarPrompt`) | Safe: unconditional |
| `getSessionEvents` at render | Only `hasGoal` and `sessionHasFlowEvents`, both slot predicates. Fixed by D5, tested in `slot-gate-session-events.test.tsx` |
| Goal, flows and teams views | Safe: `useSessionEvents` |
| `ContextLane` (composer) | Fixed by D5; the no-session call is tested |
| `AgentToolRenderer` | Safe: reads `toolContext.session`, a prop |

## Audit: sidebar (5.3)

| Item | Result |
|---|---|
| Function props (49 `on*`, `addSpawningCwd`, `clearSpawningCwd`) | Safe: called only in effects and event handlers |
| `sessions`, `headerExtra` | Fixed: memoized in `App` |
| `contextUsageMap`, `inflightBashMap`, `historyPhaseMap`, `retryAttemptMap`, error, notice and retry id sets | Fixed: equality in `SidebarSessionList`, tested |
| `useToast` callbacks (feed `headerExtra` and `ModelConfigProvider`) | Fixed: `useCallback` |
| Plugin context value and `CurrentPluginLayer` value | Fixed, tested in `plugin-context-stability.test.tsx` |
| API, display-prefs, card-section, folder-menu, embedded-app and shell-session contexts | Safe: stable values; the profile shows no other `SessionList` render |
| `hasRelayTabsForBadge`, `shouldRenderMemorySubcard` | Safe: they call `bumpSlotClaimsVersion` |
