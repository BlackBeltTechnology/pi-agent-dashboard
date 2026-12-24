# pi-api-feature-detection Specification

## Purpose
TBD - created by archiving change update-pi-core-0-83-adopt-apis. Update Purpose after archive.

## Requirements

### Requirement: Runtime feature-detection governs all new-pi API adoption

The dashboard SHALL adopt every new pi runtime API behind runtime feature-detection of the concrete surface, and SHALL NOT gate behavior on the pi version string. Detection SHALL test the surface in the form that is actually load-bearing for the adoption — for a value surface, that includes its meaningful shape (e.g. `ctx.scopedModels` is detected as a **non-empty array**, because it is present-but-empty on a default unscoped session), not mere presence. A session SHALL continue to function with no crash and no behavior regression when a surface is absent or present in its no-op shape.

Because `piCompatibility.minimum` now tracks the pinned runtime in lockstep, a surface that exists at or below the pinned version is guaranteed present on every supported pi. For such a surface the dashboard SHALL consume it unconditionally and SHALL NOT retain a fallback branch, a version comparator, or a capability flag. Retaining a fallback that no supported runtime can reach SHALL be treated as dead code and removed. Feature-detection remains required only where a surface is genuinely optional at the pinned version — for example a surface whose presence depends on the provider, transport, or host rather than on the pi version.

Where a fallback is legitimately retained, it SHALL have an explicit, reachable trigger that a test can exercise.

**The removal obligation applies to version-string gates, not to runtime probes.** A fallback whose trigger is a *version comparison* against a below-floor pi SHALL be removed. A fallback reached by *probing the surface itself* MAY be retained even when the pinned runtime always satisfies the probe, because the probe costs nothing, cannot mis-answer on a future version, and is the pattern this requirement mandates. Consequently the standing `AGENTS.override.md` and `samplingParams` detections (adopted for pi 0.84.1) are retained unchanged; their scenario framing "absent on floor pi" is superseded by the lockstep floor — the absent-branch is now unreachable in the shipped configuration but stays as a probe, and SHALL NOT be cited as dead code licensed for removal by this requirement.

#### Scenario: Surface guaranteed by the pinned version is consumed unconditionally

- **GIVEN** a pi API surface that exists at the pinned runtime version
- **WHEN** the dashboard consumes it
- **THEN** the call site SHALL be unconditional
- **AND** SHALL NOT carry a version comparison or a below-floor fallback branch

#### Scenario: Optional-at-pin surface is still feature-detected

- **GIVEN** a surface whose presence at the pinned version depends on provider, transport, or host rather than on the pi version
- **WHEN** the dashboard reaches the corresponding code path
- **THEN** it SHALL detect the surface in its load-bearing shape
- **AND** SHALL execute a documented, reachable fallback when it is absent
- **AND** SHALL NOT throw, block the session, or regress prior behavior

#### Scenario: Unreachable fallback is removed, not left in place

- **GIVEN** a fallback branch whose only trigger is a pi version below `piCompatibility.minimum`
- **WHEN** the floor is raised past that version
- **THEN** the branch and its version gate SHALL be removed in the same change
- **AND** any test that existed only to cover that branch SHALL be retired with it

### Requirement: The "pending" streaming stop reason SHALL NOT be misclassified as empty-actionable

`"pending"` (pi ≥ 0.83.0) is a partial-**streaming** stop reason. The change SHALL first establish whether `"pending"` can reach the terminal `agent_end` assistant message that `turn-actionability.ts` classifies (via the bridge extension); the classifier change SHALL be written only for the shapes that actually reach it, and the reachability finding SHALL be recorded. Where a `"pending"` turn does reach the classifier, it SHALL be treated as an in-progress turn and SHALL NOT be classified as `empty-actionable`. The change SHALL NOT suppress the `EmptyActionableGuard` for turns that are genuinely idle (non-`"pending"`). Error precedence SHALL remain unchanged: a `"pending"` turn carrying an error SHALL still classify as `error`. Because `#7272` converts unmapped terminal provider stop reasons to provider errors pi-side, the classifier SHALL continue to resolve provider-error turns through the existing `error` branch without expecting raw terminal reason strings.

#### Scenario: Pending partial is not treated as empty

- **GIVEN** an assistant turn with `stopReason === "pending"` reaching the classifier with no visible text or tool call
- **WHEN** the turn is classified
- **THEN** the result SHALL be an in-progress/`normal` classification
- **AND** SHALL NOT be `empty-actionable`

#### Scenario: Genuinely idle non-pending turn still guarded

- **GIVEN** an assistant turn that is empty and whose stop reason is NOT `"pending"`
- **WHEN** the turn is classified
- **THEN** the `EmptyActionableGuard` behavior SHALL be unchanged from today

#### Scenario: Provider-error turns still classify as error

- **GIVEN** an assistant turn whose stop reason maps to a provider error (including 0.83.0 unmapped-terminal-reason → error conversion)
- **WHEN** the turn is classified
- **THEN** the result SHALL be `error`

### Requirement: outputPad is a TUI setting with no dashboard surface (documented no-op)

`outputPad` is a pi **TUI horizontal-padding setting** (`docs/settings.md`, `#6168`) that predates the current pin — it is not a custom-message-renderer API and is not new in 0.82/0.83. The dashboard renders in its web client, not pi's TUI, so `outputPad` has no dashboard surface to consume. This requirement SHALL be satisfied as a documented no-op recording that rationale; the change SHALL NOT introduce a pi custom message renderer solely to consume `outputPad`, and the absence SHALL NOT be treated as a gap.

#### Scenario: outputPad has no web-client surface

- **GIVEN** the dashboard renders in the web client and registers no pi TUI custom message renderer
- **WHEN** the `outputPad` adoption is evaluated
- **THEN** the requirement SHALL be considered satisfied as a documented no-op
- **AND** no renderer SHALL be introduced and no code SHALL land for it

### Requirement: The pi 0.84.1 delta-only `message_update` change SHALL be recorded as not applicable

pi 0.84.1 removed the cumulative `message` field and `assistantMessageEvent.partial` from `message_update`. That change applies ONLY to pi's JSON and RPC **stdout** protocols (`dist/modes/json-event.d.ts`, `toJsonEvent()`, `JsonAgentSessionEvent`). The in-process `ExtensionAPI` event surface (`dist/core/extensions/types.d.ts`) is unchanged. The dashboard SHALL continue to consume the in-process surface and SHALL NOT implement delta-accumulation, dual-shape reduction, or replay-compaction rework for this release.

#### Scenario: In-process event shape is unchanged across the bump

- **WHEN** `MessageUpdateEvent` in `dist/core/extensions/types.d.ts` is compared between pi 0.83.0 and 0.84.1
- **THEN** the interface SHALL be identical
- **AND** it SHALL still declare `message: AgentMessage`

#### Scenario: The bridge consumes the in-process surface

- **WHEN** the bridge subscribes to core events
- **THEN** it SHALL do so via `pi.on(<eventType>, handler)` from the in-process `ExtensionAPI`
- **AND** it SHALL NOT parse pi's JSON/RPC stdout event stream

#### Scenario: The RPC keeper is outbound-only

- **WHEN** the RPC keeper sidecar communicates with a spawned `pi --mode rpc` process
- **THEN** it SHALL only write RPC command lines to the keeper socket
- **AND** it SHALL NOT read pi stdout as an event stream

### Requirement: pi 0.84.1 surfaces adopted behind runtime feature-detection

Each pi 0.84.1 surface the dashboard adopts SHALL be feature-detected on its concrete shape, never on the pi version string, and SHALL have an explicit fallback reproducing pre-adoption behavior for sessions at or above `piCompatibility.minimum`.

#### Scenario: `AGENTS.override.md` present

- **WHEN** the running pi recognizes `AGENTS.override.md` as a context-file name
- **THEN** the dashboard SHALL treat that file as shadowing the directory's `AGENTS.md`

#### Scenario: `AGENTS.override.md` absent on floor pi

- **WHEN** the running pi does not recognize `AGENTS.override.md`
- **THEN** the dashboard SHALL fall back to normal `AGENTS.md` ancestor inheritance with no crash and no behavior regression

#### Scenario: `samplingParams` present

- **WHEN** the running pi's model config accepts a `samplingParams` record
- **THEN** custom-model configuration SHALL be able to carry arbitrary OpenAI-compatible sampling parameters

#### Scenario: `samplingParams` absent on floor pi

- **WHEN** the running pi's model config does not accept `samplingParams`
- **THEN** the dashboard SHALL omit the field and configure the model exactly as before

### Requirement: Fullscreen TUI mode and TUI Mermaid/LaTeX are documented no-ops

pi 0.84.1's fullscreen TUI mode and its terminal Mermaid/LaTeX rendering are TUI-only surfaces with no dashboard equivalent to add. The web client already renders both via `chat-math-rendering` (KaTeX) and `mermaid-diagram`. These SHALL be recorded as no-ops alongside `outputPad`.

#### Scenario: Fullscreen TUI mode has no web-client surface

- **WHEN** the running pi supports fullscreen TUI mode
- **THEN** the dashboard SHALL expose no corresponding setting or control
- **AND** no dashboard behavior SHALL change

#### Scenario: TUI Mermaid/LaTeX does not displace the existing web renderers

- **WHEN** the running pi renders Mermaid and LaTeX in its own transcript
- **THEN** the web client SHALL continue to render them via its existing KaTeX and Mermaid components

### Requirement: The `tool_call` `terminate` result field SHALL be recorded as having no dashboard consumer

pi 0.84.1 added `ToolCallEventResult.terminate?: boolean` (`dist/core/extensions/types.d.ts`), which lets an extension stop an all-terminating tool batch without another model call. It takes effect ONLY for a handler that blocks the call.

The dashboard bridge forwards `tool_call` as a pass-through event. It ALSO registers a blocking `tool_call` handler — **subagent fan-out admission** (change: `bound-subagent-fanout-under-host-pressure`) — which answers `{ block: true, reason }` for an over-cap `Agent` call so the call ends with a real errored tool result rather than an unanswered card that spins forever. That handler deliberately does NOT set `terminate`: a refusal is "not now", not a task failure, so the batch is not terminated and the model may re-issue after the running children finish. The dashboard SHALL keep recording `terminate` as audited-with-no-consumer and SHALL NOT set it.

#### Scenario: The pass-through forwarder does not block tool calls

- **WHEN** the bridge's pass-through `tool_call` forwarder is inspected
- **THEN** `tool_call` SHALL appear in the pass-through event list
- **AND** that handler SHALL return no `block` and no `terminate` result

#### Scenario: The admission handler blocks but never terminates

- **GIVEN** an `Agent` call refused by subagent fan-out admission
- **WHEN** the blocking handler's result is inspected
- **THEN** it SHALL carry `block: true` and a reason
- **AND** it SHALL NOT set `terminate`
- **AND** the blocked call SHALL still yield a terminal errored tool result

#### Scenario: A future blocking handler makes the field live

- **WHEN** a later change makes a blocking `tool_call` handler set `terminate: true`
- **THEN** this requirement SHALL be revisited, because `terminate` then governs whether the blocked batch triggers a follow-up model call

### Requirement: Tool `ctx.cwd` is honoured by dashboard-registered tools

The pinned runtime's built-in filesystem and shell tools now honour `ctx.cwd` rather than ignoring it. The dashboard's own registered tools SHALL be audited against the same defect class: any tool that resolves a filesystem path or spawns a process SHALL resolve it against `ctx.cwd` when one is supplied, and SHALL NOT silently fall back to the host process working directory. Where a dashboard tool is intentionally cwd-independent, that independence SHALL be recorded rather than left implicit.

#### Scenario: Dashboard tool resolves a relative path against ctx.cwd

- **GIVEN** a dashboard-registered tool that accepts a filesystem path
- **WHEN** it is invoked with a relative path and a `ctx.cwd` that differs from the host process cwd
- **THEN** the path SHALL resolve against `ctx.cwd`

#### Scenario: Cwd-independent tool is documented as such

- **GIVEN** a dashboard-registered tool that performs no path or process resolution
- **WHEN** the `ctx.cwd` audit is applied
- **THEN** the tool SHALL be recorded as cwd-independent
- **AND** no cwd handling SHALL be added to it

#### Scenario: No behavior depended on the previous ignore-cwd semantics

- **WHEN** the audit is performed
- **THEN** the change SHALL confirm that no dashboard code path relied on built-in tools ignoring `ctx.cwd`
- **AND** the finding SHALL be recorded

### Requirement: Abort SHALL cancel an in-progress manual compaction without stranding the compacting latch

The pinned runtime's RPC `abort` now genuinely cancels an in-progress manual compaction; previously it reported success without cancelling. The dashboard's compaction state SHALL reflect that: when a manual compaction is aborted, the server-side `compacting` indicator SHALL clear, and the session SHALL return to an idle, promptable state. The indicator SHALL NOT depend solely on a compaction-failure event to clear, because the abort path may complete without emitting one.

#### Scenario: Abort during manual compaction clears the indicator

- **GIVEN** a session with a manual compaction in progress and the `compacting` indicator set
- **WHEN** the user aborts
- **THEN** the compaction SHALL be cancelled
- **AND** the `compacting` indicator SHALL clear
- **AND** the session SHALL accept a subsequent prompt

#### Scenario: Compaction failure still clears the indicator

- **GIVEN** a session with a manual compaction in progress
- **WHEN** the compaction fails and the runtime emits its compaction-failure event
- **THEN** the `compacting` indicator SHALL clear as before

#### Scenario: Indicator does not strand after abort

- **GIVEN** an abort that cancels a compaction without emitting a compaction-failure event
- **WHEN** the abort completes
- **THEN** the `compacting` indicator SHALL NOT remain set

### Requirement: In-memory session restore SHALL be re-verified against the pinned runtime

The dashboard uses the runtime's in-memory session manager for its internal draft-agent path. The pinned runtime adds an API for restoring externally stored session entries. Because this surface is reached through runtime internals that are not exported and therefore cannot fail at build time, the change SHALL verify the in-memory session path against the pinned runtime at runtime, not by inspection alone, and SHALL record the result. Where the new restore API supersedes the dashboard's current construction, the dashboard SHALL adopt it; where it does not, the non-adoption SHALL be recorded with its reason.

#### Scenario: In-memory session path verified at runtime

- **WHEN** the dashboard's internal draft-agent path runs against the pinned runtime
- **THEN** it SHALL complete without a runtime symbol or shape error
- **AND** the verification SHALL be recorded as evidence, not assumed from a green unit-test run

#### Scenario: Restore API adoption decision is recorded

- **WHEN** the new external-entry restore API is evaluated
- **THEN** the change SHALL either adopt it or record why the existing construction is retained

### Requirement: The pinned runtime's TUI-only and non-consumed provider changes SHALL be recorded as documented no-ops

The pinned runtime ships TUI-only behavior (transcript navigation, working indicators, mouse and keybinding handling, image detection, and startup signal handling) and provider/catalog changes for providers and models the dashboard does not consume. The dashboard renders in its web client and SHALL NOT introduce TUI surfaces to consume TUI-only behavior. These SHALL be satisfied as documented no-ops, following the established precedent for prior TUI-only settings, and their absence SHALL NOT be treated as a gap.

#### Scenario: TUI-only behavior has no web-client surface

- **GIVEN** the dashboard renders in the web client and registers no pi TUI surfaces
- **WHEN** a TUI-only change is evaluated for adoption
- **THEN** the requirement SHALL be considered satisfied as a documented no-op
- **AND** no code SHALL land for it

#### Scenario: Provider change with no dashboard consumer is recorded

- **GIVEN** a provider or catalog change for a provider the dashboard does not route
- **WHEN** it is evaluated for adoption
- **THEN** it SHALL be recorded as audited with no dashboard consumer
- **AND** no task SHALL be created for it

### Requirement: Dropped and added runtime sub-dependencies SHALL be verified as unreferenced before the bump lands

The pinned runtime drops internal sub-packages and adds a replacement. The change SHALL verify by repo-wide search that no in-repo source, package manifest, or script references a dropped sub-package, and SHALL record the evidence. The dashboard SHALL import the runtime only through specifiers it already uses, and SHALL NOT take a new dependency on a runtime-internal sub-package.

#### Scenario: Dropped sub-packages are unreferenced

- **WHEN** the repo is searched for references to the dropped runtime sub-packages
- **THEN** there SHALL be zero references in source, manifests, and scripts
- **AND** the finding SHALL be recorded as evidence

#### Scenario: Import surface is unchanged

- **WHEN** the dashboard's runtime import sites are enumerated
- **THEN** they SHALL use only the specifiers already in use before the bump
- **AND** no newly published subpath SHALL be adopted by this change

### Requirement: The dashboard model-list filter SHALL NOT be replaced by `ctx.scopedModels` while it is a startup snapshot

The bridge SHALL keep filtering the published model list by re-applying the session's `enabledModels` patterns to the current catalogue on every push. `ctx.scopedModels` is resolved once at startup and pi does not export its pattern resolver, so it would hide in-scope models discovered after startup. This non-adoption SHALL be revisited when pi re-resolves the scope on catalogue refresh or exports its resolver.

#### Scenario: Late-discovered in-scope model is published
- **WHEN** `enabledModels` contains `myprovider/*` and `myprovider`'s models are discovered after session start
- **THEN** the next model-list push SHALL include those models

### Requirement: The dashboard thinking-level derivation SHALL NOT be replaced by pi-ai's

The bridge SHALL keep its single `supportedThinkingLevels` derivation (`model-selector`). pi-ai 1.0.0 `getSupportedThinkingLevels` is not equivalent: it offers `max` whenever the model's `thinkingLevelMap.max` is not `undefined`, with no runtime-capability gate, and returns `["off"]` for models without thinking metadata, where the dashboard omits the field. This non-adoption SHALL be revisited if pi-ai adds a runtime-capability gate.

#### Scenario: max stays fail-closed
- **WHEN** a model declares `thinkingLevelMap.max` and the session runtime does not advertise `max`
- **THEN** the published levels SHALL NOT include `max`

### Requirement: pi 0.87 event and session-entry shapes SHALL be tolerated

The bridge, server and client SHALL accept the 0.87 extension-event and session-entry shapes without failing: `agent_before_settle` events, the expanded `turn_end` boundary fields, and `context_edit` session entries. A `context_edit` entry SHALL NOT remove or alter any message in the dashboard's rendered history, because it changes only future model context.

#### Scenario: context_edit on replay
- **WHEN** a session JSONL containing a `context_edit` entry with `replacement: null` is replayed
- **THEN** the targeted message SHALL still render in the dashboard chat
- **AND** replay SHALL NOT error on the unfamiliar entry type

#### Scenario: agent_before_settle forwarded without side effects
- **WHEN** pi emits `agent_before_settle`
- **THEN** the session status SHALL NOT transition to idle on that event alone

### Requirement: Built-in extension and tool settings SHALL be read and written in pi's form

Where the dashboard reads or writes pi's `extensions` setting, it SHALL treat `-builtin:<name>` entries as disables of a pi built-in extension (`mcp`, `llama.cpp`, `codemode`, `tool-search`) and SHALL preserve them on write. Where it reads or writes `defaultTools`, it SHALL preserve `+name` / `-name` delta entries rather than expanding or discarding them.

#### Scenario: Round-trip preserves built-in disables
- **WHEN** the dashboard writes the `extensions` setting of a scope whose current value contains `-builtin:mcp`
- **THEN** the written value SHALL still contain `-builtin:mcp`

#### Scenario: defaultTools deltas are preserved
- **WHEN** the dashboard writes a settings file whose `defaultTools` is `["+codemode"]`
- **THEN** the written `defaultTools` SHALL still be `["+codemode"]`

### Requirement: Codemode image attachments SHALL render in the tool card

pi ≥ 1.0.0 codemode scripts attach images with `image()` (including `models.generateImages()` output): the model-issued `codemode` call's tool result carries base64 `{ type: "image", data, mimeType }` blocks. Live (`tool_execution_end`) and replayed sessions SHALL show those images on that call's tool card through the shared `image-block` accessors, and an over-ceiling image SHALL render as the existing truncated/unavailable slot, never break the message.

#### Scenario: Live codemode image
- **WHEN** a `codemode` `tool_execution_end` result contains text plus one PNG image block
- **THEN** the codemode tool card SHALL show the text and one image

#### Scenario: Replayed codemode image
- **WHEN** the same session is replayed from its JSONL
- **THEN** the tool card SHALL show the same image

### Requirement: A session whose file does not exist yet SHALL register normally

pi ≥ 0.99 (including 1.0.0) creates the session file when the first user message is sent. Session registration, state sync and sidecar metadata SHALL work for a session whose reported session-file path does not exist on disk yet, and SHALL pick up the file once it appears.

#### Scenario: Fresh session before first prompt
- **WHEN** a session is spawned and registers before any user message
- **THEN** it SHALL appear in the dashboard with its cwd and model
- **AND** no error SHALL be logged for the missing session file

### Requirement: pi 0.87–1.0 TUI-only and non-consumed changes SHALL be recorded as documented no-ops

The adoption record SHALL list, as having no dedicated dashboard surface: the `system` theme and OKHSL/`#rgb` theme colors, `fullscreenWheelScrollLines`, the startup header change, ChatGPT sign-in on the OpenAI provider, the GPT-6.1 Sol Codex default, HTML-export hidden-message toggles, pi's TypeScript 7 build and removal of `tsx`, `provider_stream_event`, llama.cpp and Jev classifier models, per-model image input limits, and the `builtin:<name>` naming of built-in extensions in RPC source info (no dashboard code parses `<inline:` / `<builtin:` names); and from 0.99.2–1.0.0: the fullscreen-by-default TUI (dashboard tmux sessions keep pi's default, no `tuiMode` override), `quietStartup: "header"`, leaner codemode descriptions and errors, Radius in `/login` (`radius` stays excluded from the registry), MCP OAuth hardening, `/reload` enabling newly added `defaultTools`, and `--provider` without `--model` failing (the dashboard never passes `--provider`). The generic pi settings page MAY expose `quietStartup` and `theme` (including the `system` theme) as ordinary rows of the user's global pi settings; that is not a dedicated surface. `tuiMode` and `fullscreenWheelScrollLines` stay JSON-only on that page. The dashboard SHALL still never set or override any of these values for the sessions it starts.

#### Scenario: No-op list is present
- **WHEN** the change is archived
- **THEN** the feature-detection spec SHALL name each listed item as a no-op with the reason

#### Scenario: Settings rows are not an override
- **GIVEN** the user has not set `tuiMode` in the pi settings page
- **WHEN** the dashboard starts a pi session in tmux
- **THEN** no `tuiMode` value SHALL be passed or written by the dashboard

### Requirement: pi 1.0.1–1.1.0 changes SHALL be recorded as adopted, not consumed, or no-ops

The adoption record SHALL list:
- **Adopted:** `samplingParamsByThinkingLevel` passthrough (this capability); `tool_execution_end.durationMs` (`event-reducer`); the `azure-openai-responses` → `azure` rename (`provider-auth-server`, `provider-auth-ui`); `--no-mcp` (`plugin-spawn-scope`, change `spawn-scope-no-mcp`); MCP project overrides (`mcp-client-config`, change `mcp-client-project-overrides`).
- **Forwarded, not consumed:** `agent_settled.aborted`. Unread and push fire on the `agent_end` status edge before the settle, and a user abort is already visible through `stopReason: "aborted"` and the retry-cancel tombstone. The bridge SHALL forward the field unchanged.
- **Documented no-ops**, each with its reason:
  - TUI only: `registerToolRenderer`, `outputPad`, the tool render-context `durationMs`, OSC 7501 program status (dashboard sessions are headless, or under tmux, which doesn't forward it), the `Home`/`End` keys, and fullscreen selection fixes.
  - The dashboard keeps explicit allowlists: `--tools` `+name`/`-name` and `*` patterns.
  - Model registry-derived: Claude Haiku 5.5, GPT-6 Luna, llama.cpp decision models and Cloudflare Clef classifiers.
  - Inside pi: the Nix flake, the Radius org-disabled model filter, MCP OAuth hardening, CIMD and `/mcp` live updates, the retry additions (`server_busy`, Mistral `finish_reason: "error"`, Bedrock stream stalls; pi-ai classifies them and the dashboard reads pi's retry events instead of replicating the classifier), codemode output separators and image persistence, the 3.5 chars/token context estimate, and the pricing-tier fixes.
  - Covered by the repo's own pinning: the removal of npm shrinkwrap (resolution is pinned by `pnpm-workspace.yaml` overrides and the runtime lock).
  - Out of scope for this change: managed-installer `pi update` retention; managed-install discovery is a separate spike.
  - Handled by a dependency change: the 1.0.4 `--tools` behaviour change (an allowlist keeps MCP tools), in `spawn-scope-no-mcp`.

#### Scenario: Audit list is present
- **WHEN** the change is archived
- **THEN** the feature-detection spec SHALL name each listed item with its classification and reason

#### Scenario: aborted is forwarded unchanged
- **WHEN** pi emits `agent_settled` with `aborted: true`
- **THEN** the forwarded dashboard event SHALL carry `aborted: true`, and session status SHALL resolve exactly as for `aborted: false`

### Requirement: Per-thinking-level sampling parameters SHALL pass through model re-registration

When the bridge re-registers a `models.json` model with its native metadata, it SHALL carry the entry's `samplingParamsByThinkingLevel` (pi ≥ 1.0.2) unchanged, as it carries `samplingParams`. The field SHALL be omitted when the native entry declares none, and SHALL NOT be validated or rewritten by the dashboard. The server's internal registry SHALL carry it the same way.

#### Scenario: Per-level sampling survives re-registration
- **WHEN** a `models.json` model declares `samplingParamsByThinkingLevel: { "high": { "temperature": 0.2 } }`
- **THEN** the model the bridge registers SHALL carry the identical `samplingParamsByThinkingLevel` value

#### Scenario: Absent field stays absent
- **WHEN** a `models.json` model declares no `samplingParamsByThinkingLevel`
- **THEN** the registered model SHALL have no `samplingParamsByThinkingLevel` key

### Requirement: pi 1.2.0–1.3.0 changes SHALL be recorded as adopted, not consumed, or no-ops

The adoption record SHALL list:
- **Adopted:** the floor raise to 1.3.0 (`pi-core-version-check`); Retry turns receive `before_agent_start` contributions, including the team-guard skill filter (`agent-session-context-injection`); single-bang output sent with `deliverAs: "followUp"` (`command-routing`); the follow-up drain on `agent_settled` (`mid-turn-prompt-queue`); `sessionShareDestination` (`pi-agent-settings-editor`); `before_agent_start.messageType`, adopted on 2026-12-05 by `context-manager-kernel` (`context-manager-runtime`: the context manager sends its per-turn message on `messageType: "user"` runs only, and a contract test pins that a manual Retry run arrives as `messageType: "custom"`), after this audit had recorded it as audited, not consumed.
- **Audited, not consumed:** pi's published JSON Schemas for settings, models, keybindings and themes (not in pi's `exports`; deriving `pi-settings-schema.ts` from them is a separate change); `reachesTools` and namespace `aliases` (no dashboard tool reaches other tools); `PI_CLIPBOARD_OSC52` (a pi process environment variable).
- **Documented no-ops**, each with its reason:
  - `enabledModels` / `--models` scope resolution (1.3.0): pi now resolves an exact model reference first and keeps every provider for an ambiguous bare id, with a warning (`dist/core/model-resolver.js` `resolveModelScope`). The dashboard mirror (`packages/shared/src/enabled-models-match.ts`, minimatch on `provider/id` and bare `id`) already counts every provider, so the two now agree more closely. The remaining difference (ids that minimatch reads as globs, e.g. `[1m]`) also existed in 1.1.0 and is left for a follow-up.
  - Changelog-sourced, not code-verified (marked `unverified` in `evidence.md`): the provider fixes listed below and the #10267 section-retention fix.
  - Fixed inside pi: dropping a previous model's thinking on model switch; additional transient-error retry patterns (the dashboard reads pi's retry events instead of replicating the classifier); malformed tool-call JSON validation and invalid `\u` escapes; the symlinked `AGENTS.md` in a nested worktree; `~` expansion in resource-filter settings; the `ctx.ui.custom` overlay `done()` fix; codemode worker limits and timings; provider fixes (OpenCode, Gemini/Vertex, Xiaomi MiMo, Mistral stream timeout, Anthropic error-tool-result images, OpenRouter placeholder prices); the GPT-6 thinking-level cache preservation; per-key OpenRouter model lists (registry-derived).
  - Resumed sessions keep their active tools: the `context-budget` meter's `session_start` filter now applies over the restored set.
  - `pi mcp list --json` reports `resources: true` instead of counts: `mcp-client-plugin` reads neither field.
  - pi's MCP config rules that `mcp-client-plugin/src/core/pi-rules.ts` mirrors (`dist/core/mcp-servers.js`, `dist/extensions/mcp/config.js`) are byte-identical in 1.1.0 and 1.3.0, so the mirror needs no change. The `pi mcp login --timeout` help-text fix is CLI-only.
  - Print mode exits 1 on a truncated final response: the `memory-eval` judge already treats a non-zero exit as a failed judgement.
  - TUI only: the `showHardwareCursor` drawing change (key, type and default unchanged), shifted-symbol keybindings, overlay mouse-wheel scrolling, and terminal colour-reply leaks.
  - Not used by the dashboard: the theme `$schema` move, the removed experimental `pi-client`/`pi-protocol`/`pi-server` packages, the dropped `./client` and `./experimental/plugin` exports, and the `@earendil-works/chord` dependency. A repo-wide search finds no import of any of them; `chord` appears only in `pnpm-workspace.yaml` and the lockfile, which the bump regenerates.
  - Changed in pi, no dashboard writer: `kimi-coding` uses Chat Completions at `api.kimi.com/coding/v1`, and `models.json` base-URL overrides must include `/v1`. The dashboard writes none, and `quota-plugin` calls Kimi's usage API directly.

#### Scenario: Audit list is present
- **WHEN** the change is archived
- **THEN** the feature-detection spec SHALL name each listed item with its classification and reason

#### Scenario: messageType adoption is recorded
- **WHEN** `context-manager-kernel` is archived
- **THEN** the record SHALL list `before_agent_start.messageType` under Adopted, naming `context-manager-kernel` and 2026-12-05
- **AND** it SHALL no longer list it under Audited, not consumed

### Requirement: pi 1.4.0–1.5.0 changes SHALL be recorded as adopted, not consumed, or no-ops

The adoption record SHALL classify every pi 1.4.0–1.5.0 change that reaches a dashboard surface as adopted, audited but not consumed, or a documented no-op, and SHALL give the reason for each. The scenarios below list the items.

#### Scenario: Adopted items are recorded
- **WHEN** the change is archived
- **THEN** the record SHALL name as adopted the floor raise to 1.5.0, with the extension `typebox` devDependency restated as the loader-alias pin (`pi-core-version-check`)
- **AND** project-trust precedence, where a recorded entry decides before implicit trust (`pi-trust-mirror`)
- **AND** `"disabled"` for `httpIdleTimeoutMs` / `websocketConnectTimeoutMs`, added to the `docs/settings.md` type column in 1.5.0 (pi's runtime parser has accepted it and pi's settings JSON schema has described it since 1.3.0; the typed PATCH accepts exactly that spelling), and the new `compaction.reserveTokens` description (`pi-agent-settings-editor`)
- **AND** the `SystemRoot`-aware WSL-launcher check and the `access(F_OK)` existence check, both shipped in 1.4.0 (`windows-git-bash-runtime`)
- **AND** BOM-tolerant `mcp.json` reads (`mcp-client-config`), also in the blender and craft-apps `mcp-register` readers
- **AND** the `!`/`!!`/slash-exec exit status read from `pi.exec`'s `ExecResult.code`; pi has no `exitCode` field, so a pre-existing defect forwarded every exit as `0`, and with 1.5 an over-cap (`truncated`) run as a success (`bash-execution`)
- **AND** trust-path comparison by pi's `pathsEqual` (both paths resolved; case-insensitive on Windows) in three places: the bridge's recorded-entry check, so a refusal saved with different casing or under a non-normalised key withholds the bridge's yes (`pi-trust-mirror`); the remote-trust digest's exclusion of the user's own `.agents/skills` (`pi-trust-mirror`); and the resource-toggle gate's own-folder check, because pi's `getEntry` now returns the stored key spelling (`cross-scope-resource-disable`). The host predicate reads through pi's `ProjectTrustStore` and inherits the match
- **AND** the pi-written `extensionChangelogVersions` key in the read-only managed list, and the new `collapseChangelog` description as its hint (`pi-agent-settings-editor`)
- **AND** `minimatch` `^11.0.3` for the shared `enabledModels` matcher, in lockstep with pi's `resolveModelScope` (raised to `^11.0.9` by `update-pi-core-1-8-adopt-apis`, where the matcher reports no match for a pattern minimatch rejects while pi fails with an error)
- **AND** tool-argument validation on `@earendil-works/pi-schema`: tests asserting pi's argument-validation semantics drive pi-ai's `validateToolArguments`, and validator-wording fixtures use pi-schema's `- <path>: <message>` lines; the `Validation failed for tool "<name>":` prefix the ctx renderer keys on is unchanged

#### Scenario: Audited items are recorded with reasons
- **WHEN** the change is archived
- **THEN** the record SHALL name as audited but not consumed `Usage.cost.totalFromProvider` and `AssistantMessage.responseModel` (no consumer)
- **AND** `pi.changelogPath` and condensed extension changelogs (the dashboard has its own changelog UI)
- **AND** `pi.exec({ maxBuffer })`: the bridge's only caller (the `!`/`!!`/slash-exec path) keeps pi's default cap; `truncated` / `killed` are not surfaced separately, because an over-cap run already carries a nonzero `code`
- **AND** `ctx.ui.custom({ blocked })` (no caller), `keyText` / `keyHint` (no pi keybinding rendering), and `MarkdownTransformContext` `messageId` / `timestamp` (not rendered through pi)
- **AND** `selfUpdateCommand` / `PI_SELF_UPDATE_COMMAND`, deliberately left out of the typed form and reachable only through the raw JSON editor: its value is an argv array with `{packageName}` / `{version}` / `{installSpec}` placeholders, for which the typed editor has no control (like `npmCommand`); it is read from agent-directory settings only and `PI_SELF_UPDATE_COMMAND` takes precedence; and the dashboard's pi-core updater runs `pi update` for a globally installed pi (so a configured `selfUpdateCommand` / `PI_SELF_UPDATE_COMMAND` is honoured there), with npm as fallback
- **AND** MCP OAuth `clientRegistration: "auto"` and the CIMD default (the dashboard's mirror of pi's entry rules did not validate the field until `update-pi-core-1-8-adopt-apis` ported pi's rules; the writer adds no `oauth` of its own)
- **AND** the OAuth `device_code` login-event options `openBrowserOnConfirm` / `copyCodeOnConfirm` (pi: clients may ignore them; the dashboard copies only `userCode`, `verificationUri`, `intervalSeconds` and `expiresInSeconds`)
- **AND** pi-ai no longer re-exporting TypeBox (no dashboard file imports `Type`, `Static` or `TSchema` from `@earendil-works/pi-ai` or `@earendil-works/pi-coding-agent`; extensions import `typebox`, which pi's loader aliases)

#### Scenario: Documented no-ops are recorded with reasons
- **WHEN** the change is archived
- **THEN** the record SHALL list as no-ops: OpenRouter cost totals now billed (usage totals sum `cost.total`, so values shift with no code change)
- **AND** changes or fixes inside pi: compaction triggering; extension tools default-active on resume and `setActiveTools` ordering (the `context-budget` filter is order-preserving); the session-write-failure in-memory state; the `/tree` summary and terminal-title escape fixes; `pi install`/`remove` symlink and nested-lock handling and npm audit output; provider attribution headers (no `before_provider_headers` handler); default-model and provider catalogue changes (no hard-coded model ids)
- **AND** TUI-only changes: keybinding hints, Apple Terminal Shift+Enter, Rex OSC sequences, and `terminal.clearOnShrink`'s `PI_CLEAR_ON_SHRINK` fallback
- **AND** the pi-ai OAuth provider modules (`github-copilot`, `kimi-coding`, `meta`, `radius`): verification and authorization URLs now pass the shared `trustedHttpUrl` check inside pi, with no change to the login-event shape the dashboard consumes
- **AND** the removed `examples/extensions/sandbox/` (referenced only by research prose) and the `@earendil-works/pi-ai/models` subpath for extensions (the dashboard imports the pi-ai root only)

#### Scenario: selfUpdateCommand is not a typed form row
- **WHEN** the pi settings page renders in Form mode
- **THEN** no editable control for `selfUpdateCommand` SHALL be offered
- **AND** a typed PATCH naming `selfUpdateCommand` SHALL be rejected with `400` pointing to the raw JSON editor

### Requirement: pi 1.5.1–1.6.0 changes SHALL be recorded as adopted, not consumed, or no-ops

The adoption record SHALL classify every pi 1.5.1–1.6.0 change that reaches a dashboard surface as adopted, audited but not consumed, or a documented no-op, and SHALL give the reason for each. The scenarios below list the items.

#### Scenario: Adopted items are recorded
- **WHEN** the change is archived
- **THEN** the record SHALL name as adopted the floor raise to 1.6.0 (`pi-core-version-check`, `provider-auth-server`)
- **AND** the `cacheWarming` default `"idle"` and its new description (1.5.1)
- **AND** the bridge shutdown fallback moved from 500 ms to an `unref()`'d 5 s in an extracted module (`bridge-shutdown.ts`), because since 1.5.1 pi exits cleanly on its own when idle and its `dispose()` waits for in-progress credential writes (`bridge-extension`)
- **AND** the residual risks: Windows `taskkill /F` stops, SIGKILL 2 s after SIGTERM, an idle interactive dispose ended by the ladder's SIGTERM, a headless ladder outlasting the fallback, and an unlinked keeper-hosted pi SIGKILLed by its keeper

#### Scenario: Audited items are recorded with reasons
- **WHEN** the change is archived
- **THEN** the record SHALL name as audited but not consumed `registerMarkdownTransformer` `messageTypes` / `MarkdownMessageType` (the dashboard registers no Markdown transformer)
- **AND** `ctx.ui.custom()` overlays honouring `blocked` (no dashboard caller)
- **AND** pi-ai's `./session-resources`, `./lazy-bedrock-provider` and `./lazy-oauth` subpaths (no consumer; OAuth providers are read through pi-coding-agent, `provider-auth-server`)
- **AND** `AgentSessionRuntime.takeUnreportedDiagnostics()` (the dashboard hosts no `AgentSessionRuntime`)
- **AND** the `pi auth login|logout` shell commands (the dashboard has its own provider-auth flow)
- **AND** `ModelRuntime.settleCredentialWrites()` on the server's and `nano-banana`'s runtimes (needs an exit barrier; split out to `settle-server-credential-writes-on-exit`)
- **AND** `models.json` `compat.promptCacheKeyMode` / `compat.requiresNonNullAssistantContent` (the dashboard mirrors no `compat` keys)

#### Scenario: Documented no-ops are recorded with reasons
- **WHEN** the change is archived
- **THEN** the record SHALL list as no-ops: pi-tui `render()` returning `readonly string[]` (the dashboard's only TUI component builds a fresh array and nothing mutates render output)
- **AND** reload during a streaming response or a compaction throwing "Wait for the current response to finish before reloading." (the bridge already reports a throwing reload as a `/reload` error; `npm run reload` leaves busy sessions on old code)
- **AND** delivered image-only steer / follow-up messages leaving pi's pending queue (unblocks the follow-up drain's `hasPendingMessages()` gate)
- **AND** runtime disposal waiting for active tool aborts (covered by the 5 s fallback)
- **AND** RPC `new_session` / `switch_session` / `fork` / `clone` running `session_start` once and streaming its events (the server reads no pi RPC stdout events and sends none of those commands)
- **AND** `AgentSession.reload()` emitting `session_start` for SDK hosts bound with `bindExtensions({})` (the dashboard's only SDK use is a one-shot `createAgentSession` that never reloads)
- **AND** `pi.events` handler errors and startup diagnostics reported as extension errors or stderr diagnostics (not consumed)
- **AND** the Continue / Fork / Cancel prompt for a session whose folder is gone (the dashboard refuses such spawns with `cwd_missing`)
- **AND** `find` / `grep` path patterns relative to the search path (no dashboard caller passes one)
- **AND** RPC shutdown no longer interrupted by stdin EOF or a single signal (the ladder sends one SIGTERM, then SIGKILL)
- **AND** `pi.exec` reporting 128 + signal for a signal-terminated command (the bridge forwards `code` verbatim, `bash-execution`)
- **AND** transcript-content fixes delivered through the generic event path (Esc-aborted batch results, MCP tools surviving resume, very long bash output lines, `!`/`!!` truncation notice, `/copy` skipping aborted messages)
- **AND** changes inside pi with no dashboard code: default model moves (no product code hard-codes a pi default model id), Qwen Token Plan gateways and retired ids, Anthropic message threads, the OpenAI reasoning-drop notice, provider retries, grep context lines, `"tools": []` omission, the llama.cpp default port, prompt-template argument quoting, MCP transport and sign-in fixes, steering image resizing, and TUI / Mermaid / Kitty fixes
- **AND** pi's default system prompt and the mirrored trust files, byte-identical between 1.5.0 and 1.6.0

### Requirement: pi 1.6.1–1.7.0 changes SHALL be recorded as adopted, not consumed, or no-ops

The adoption record SHALL classify every pi 1.6.1–1.7.0 change that reaches a dashboard surface as adopted, audited but not consumed, or a documented no-op, and SHALL give the reason for each. The scenarios below list the items.

#### Scenario: Adopted items are recorded
- **WHEN** the change is archived
- **THEN** the record SHALL name as adopted the floor raise to 1.7.0 (`pi-core-version-check`, `provider-auth-server`)
- **AND** the four `notices.*` settings replacing `showCacheMissNotices`, with pi's load-time migration mirrored on read and on a `notices` write (1.6.1, `pi-agent-settings-editor`)
- **AND** the removal of `enableInstallTelemetry` from the typed settings (1.7.0, `pi-agent-settings-editor`), announced in the CHANGELOG with its side effect: pi ≥ 1.7.0 always sends provider attribution headers, and the former toggle no longer opts out (`client-identity.js`)
- **AND** the pi-ai dependency delta: `@google/genai` 2.32.0 → 3.6.1 and the new `@aws-sdk/credential-provider-node` (no repository import through pi-ai)
- **AND** the residual risks: a session on pi 1.6.0 ignores `notices.*`, loses the legacy value after the first dashboard `notices` write, and is flagged below the floor; `windows-git-bash-runtime` "Active git/bash source is observable via API and UI" stays stale until `sync-pi-shell-git-on-path`

#### Scenario: Audited items are recorded with reasons
- **WHEN** the change is archived
- **THEN** the record SHALL name as audited but not consumed terminal program resume (OSC 7577; the dashboard never re-runs pi's printed command)
- **AND** `--agent-dir` (the server's `resolvePiAgentDir` replica reads only its own environment, as before; a user-launched `pi --agent-dir` edits another profile, as `PI_CODING_AGENT_DIR` already did)
- **AND** `generateImages()` `{ aspectRatio, size }` (nano-banana calls `generateImages` without them; follow-up there)
- **AND** Radius and Copilot decision models and `models.classify()` `responseId` (no dashboard caller)
- **AND** `createAgentSessionServices()` reporting an invalid `models.json` in `diagnostics` (candidate follow-up; the dashboard's only SDK use is the one-shot commit-draft session)
- **AND** `after_provider_response` firing for HTTP 4xx/5xx and each retry (candidate follow-up; the bridge does not subscribe to it)
- **AND** the bash tool's `fullOutputError` / `full_output_error` (candidate follow-up; no dashboard renderer reads it)
- **AND** dialog `blockedKind` (owned by `add-supervised-tool-approval`; it needs no floor)

- **AND** pi's Windows shell lookup step through the `git.exe` on PATH (`git var GIT_SHELL_PATH`, 1.6.1) as split into its own change `sync-pi-shell-git-on-path`, because the `resolvePiShell` replica and the `windows-git-bash-runtime` requirements must change together and need a Windows run

#### Scenario: Documented no-ops are recorded with reasons
- **WHEN** the change is archived
- **THEN** the record SHALL list as no-ops: default-model moves for `cloudflare-workers-ai`, `cloudflare-ai-gateway`, `mistral` and `ant-ling`, and the Qwen Token Plan catalogue replacement (no repository literal references the old ids)
- **AND** behaviour changes with no code change: failed OpenRouter image responses reported as errors through nano-banana's `stopReason` path; image/classifier `Usage` reasoning tokens summed and `imageOutput` ignored (`count-non-message-usage`); `getProviderAuthStatus()` reporting a failing stored `!command` key as not configured (bridge `provider-register.ts`); Radius image models in the built-in catalog (nano-banana lists only `openrouter`)
- **AND** pi's project-trust prompt passing `blockedKind: "permission"` (no decision logic changed; `decidePiTrust` replica unaffected)
- **AND** pi's default system prompt, `trust-manager.js`, `extensions/mcp/config.js` and `mcp-servers.js`, byte-identical between 1.6.0 and 1.7.0
- **AND** first-time setup asking only about analytics, `compat.supportsStrictMode` (no `compat` keys mirrored), `pi update` refusing to run from WSL, catalogue removals (no repo literal), the Copilot decision-model account filter, MCP string request ids, `enabledModels` warnings no longer repeated on RPC stderr (no consumer parses it), and `takeUnreportedDiagnostics()` session-replacement problems (no `AgentSessionRuntime` hosted)
- **AND** changes inside pi with no dashboard code: GitHub Copilot prompt-cache and cache-warming changes, provider retry classification and thinking-level fixes, Windows Ctrl+Break / SIGHUP shutdown, `!!` output excluded from the context estimate, `/llama`, key hints, Kitty images, Wayland copy, Mermaid width notes and session-loading performance fixes

### Requirement: pi 1.8.0 changes SHALL be recorded as adopted, not consumed, or no-ops

The adoption record SHALL classify every pi 1.8.0 change that reaches a dashboard surface as adopted, audited but not consumed, or a documented no-op, and SHALL give the reason for each. The scenarios below list the items.

#### Scenario: Adopted items are recorded
- **WHEN** the change is archived
- **THEN** the record SHALL name as adopted the floor raise to 1.8.0 (`pi-core-version-check`, `provider-auth-server`)
- **AND** the MCP `protocol` key and the pre-existing `oauth.clientRegistration` drift, closed by re-porting the pi-rule mirror from pi 1.8.0 in pi's check order, with a parity test against pi's published `schemas/mcp.schema.json` (`mcp-client-config`)
- **AND** the `minimatch` raise to `^11.0.9` in `packages/shared` and `packages/extension` for its security fixes, with the deliberate difference that `matchesPattern` reports no match for a glob pattern minimatch rejects, where pi fails with an error
- **AND** the dependency delta: pi-coding-agent's direct `@earendil-works/pi-schema`, `cross-spawn` 7.1.2 and `minimatch` 11.0.9, and pi-mcp's `cross-spawn` 7.1.2 and `pi-schema` dependency (no repository import through pi)

#### Scenario: Audited items are recorded with reasons
- **WHEN** the change is archived
- **THEN** the record SHALL name as audited but not consumed `pi.appendUsage()` (the usage drain already forwards every `type:"usage"` entry; recording subagent or nano-banana usage is a follow-up that must not double count)
- **AND** pi-mcp's public `validateMcpServerConfig` and `./config-schema` (transitive-only dependency; the mirror ships in the browser client; pi-coding-agent's own checks and constants are not exported)
- **AND** the MCP `2026-07-28` stateless transport and `subscriptions/listen` (pi-internal wire behaviour)
- **AND** `SessionManager.getCustomSessionDir()` and the changed meaning of `usesDefaultSessionDir()` (no dashboard caller; the scanner does not scan pi's custom session directories, before or after 1.8)
- **AND** `session_before_tree` preparation carrying the selected message, `resolveTreeNavigationTarget` and the `collectEntriesForBranchSummary` signature (the bridge reads no preparation field)
- **AND** the OpenCode and Baseten decision models (no dashboard caller)
- **AND** the `mcp.json` top-level `$schema` and `autoEnableCodemode` keys (the writer preserves every top-level key; adding `$schema` on write is a follow-up)

#### Scenario: Breaking changes are recorded with their dashboard effect
- **WHEN** the change is archived
- **THEN** the record SHALL state that `getShellConfig()` `commandTransport: "env"` (`PI_BASH_COMMAND`) is honoured by `assert-bundled-bash-resolvable.mjs` and does not affect the path-only `resolvePiShell` replica
- **AND** that a resume through pi's CLI without `--session-dir` reports the cwd's default or custom directory as the session directory and creates it lazily; when the scan root is pi's sessions root and no custom directory is set, `/new` after resuming a file from outside it now lands in the scanned default folder; the path gate's own-session read carve-out covers both that directory and the transcript's folder, and its roots are rebuilt once the directory exists (`agent-path-confinement`)
- **AND** that the OpenRouter image catalog moves 56 models to `openrouter-images` (`POST /images`), keeps 12 on `openrouter-chat-images` including nano-banana's two defaults, and removes six ids no repository literal names, so a user naming a removed id gets nano-banana's "unknown image model" error

#### Scenario: Documented no-ops are recorded with reasons
- **WHEN** the change is archived
- **THEN** the record SHALL list as byte-identical between 1.7.0 and 1.8.0: pi's default system prompt, `project-trust.js`, `trust-manager.js`, `config.js`, `settings-manager.js`, `client-identity.js`, `docs/settings.md` and pi-mcp's `validateOAuth`
- **AND** `mcp-servers.js` and `extensions/mcp/config.js` exporting existing constants with equal values, `utils/shell.js` keeping its lookup order, and `model-resolver.js` changing only the `opencode` default
- **AND** changes reaching the dashboard through existing paths with no code: unloaded llama.cpp models in the bridge's model picker, OpenRouter chat-model catalogue changes in the model list, provider retry and compaction fixes through the forwarded events, and package-filter globs minimatch rejects now failing `DefaultPackageManager.resolve()` (resource-activation view and toggle show their resolver-failure outcome instead of hanging)
- **AND** behaviour changes with no dashboard code: a second in-process `/login` for OpenAI Codex, Anthropic or Radius no longer failing with `State mismatch.` (the server runs pi's `login()` in-process), Windows MCP `command` strings with embedded arguments failing as on Linux, same-tick `prompt()` calls queuing, exit 129 with `session_shutdown` when the terminal goes away, the fix for a session resumed in another cwd, TUI key handling, WSL detection, HTML export, skill memory, Codex WebSocket and thinking-signature fixes
- **AND** the residual risk that rolling back to pi 1.7 after pi 1.8 saved its remote model catalog leaves `openrouter-chat-images` entries 1.7 does not know (pi's store, not a dashboard write)

### Requirement: pi 1.9.0 to 1.11.0 changes SHALL be recorded as adopted, not consumed, or no-ops

The adoption record SHALL classify every pi 1.9.0, 1.9.1, 1.10.0 and 1.11.0 change that reaches a dashboard surface as adopted, audited but not consumed, or a documented no-op, and SHALL give the reason for each. The scenarios below list the items.

#### Scenario: Adopted items are recorded
- **WHEN** the change is archived
- **THEN** the record SHALL name as adopted the floor raise to 1.11.0 (`pi-core-version-check`, `provider-auth-server`)
- **AND** the `google-ai-ultra` OAuth provider, derived from the runtime with an `auth_code` hint (`provider-auth-server`)
- **AND** an `info` message staying in the flow status beside a `manual_code` prompt, so Google's terms notice is shown (`provider-auth-server`)
- **AND** no unconfigured API-key row for a sign-in-only provider (`provider-auth-server`), and `pi-agent-core` joining the governed pins (`pi-core-version-check`)
- **AND** the `codemode.inlineBudget` default of `0` (was `3000`) in the settings schema
- **AND** the `markdown.showLinkUrls` setting (`pi-agent-settings-editor`)
- **AND** pi 1.11.0's literal reading of a leading `@` and Unicode spaces in tool paths, judged together with the older reading (`agent-path-confinement`, `path-containment-guard`, `credential-file-guard`, `agent-teams-openspec-apply`, `agent-teams-teammate-scope`, `team-agent-sessions`), and plain paths from the composer's file list (`file-autocomplete`)

#### Scenario: Items audited but not consumed are recorded
- **WHEN** the change is archived
- **THEN** the record SHALL name `pi.registerPendingNamespace()` / `pi.getPendingNamespaces()`, `outputSchema` in `pi.getAllTools()`, model `label` / `rank` and OAuth `signedInLabel` as available with no dashboard caller
- **AND** `ToolDefinition.directCallError`, a provider's `getDefaultModelId` and `ModelRuntime.dispose()` as having no dashboard caller
- **AND** image and decision models in `models.json` (`type`, `imageModelOverrides`, `classifierModelOverrides`) and override headers now winning over definition headers as a follow-up: the dashboard keeps treating every entry as a chat model, as pi did before 1.11.0
- **AND** the `google-interactions` API as not offered for custom endpoints and not vetted for tests against a custom Base URL

#### Scenario: Documented no-ops are recorded with reasons
- **WHEN** the change is archived
- **THEN** the record SHALL state that `reachesTools` of `codemode` returning no tools has no dashboard caller
- **AND** that the system prompt's new `model` section, and connected MCP servers moving from `mcp_servers` to a `codemode` section, need no change because dashboard code rewrites only its own, the `docs` and the `skills` sections, and the context breakdown lists every section by name
- **AND** that header-only OAuth (`google-ai-ultra`) works through the model proxy because the proxy drops its own key and pi's runtime resolves the provider's headers when it sends the request
- **AND** that `project-trust.js`, `trust-manager.js`, `core/mcp-servers.js`, `extensions/mcp/config.js`, `config.js`, `core/compaction/*.js` and `mcp.schema.json` are byte-identical between 1.8.0 and 1.11.0; `settings-manager.js` changed only by the `radiusIntroShown` and `showLinkUrls` accessors; and `utils/shell.js` only caches its lookup on Windows, in the same order
- **AND** that a stored `radiusIntroShown` key shows only in the JSON tab
- **AND** that these changes reach the dashboard through existing paths or stay inside pi: project `autoload: false` entries over a global package no longer updated or reported as outdated, symlinked context and extension files loaded once, ranked fuzzy model matches, the new Radius default model, AI Ultra allowance errors classed as final, and the cache-statistics, HTML export, llama.cpp, TUI and MCP stdio shutdown fixes
- **AND** these 1.11.0 changes: the Radius browser sign-in's pasted redirect URL and free-port fallback (`provider-auth-server`), its gateway-bound credentials (the generic flow shows the prompt, and stored credentials keep unknown fields), the account-recommended Radius default model, provider auth checks no longer refreshing an expired token, non-interactive git and ssh for package commands, `schema_enforcement_failed` classed as retryable, the image file name in `read` results, extension and resource paths keeping their Unicode spaces (the dashboard never replaced them), the Radius billing label (terminal only) and warning (an ordinary extension notification, shown in the chat), the per-key OpenRouter catalogue moving inside pi-ai, providers listing the APIs they implement, and the TUI, footer, Mermaid and transcript-rendering changes
