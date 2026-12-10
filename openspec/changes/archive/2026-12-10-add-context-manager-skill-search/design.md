# Design

## Context

See `proposal.md` for the motivation. Requirements are in `specs/context-skill-search`, `specs/skill-search-settings` and the `specs/context-manager-runtime` delta. Evidence for the ranking parameters is in `docs/research/skill-search-retrieval.md`, and the measurement kit is in `spike/skill-search-retrieval/` (the prototype ranker is `extension-snapshot/rank.ts`).

Current state that shapes the approach:

- **Prompt rendering.** pi renders the skill index in `buildSystemPromptSections` (`node_modules/@earendil-works/pi-coding-agent/dist/core/system-prompt.js:69-113`).
  - It first normalises the options (`normalizeBuildSystemPromptOptions`, `:9`), which copies `sections` with a spread and `skills` with a map. That reads accessors at normalise time and gives later turns a new `skills` array.
  - The skills section is rendered when a reader is declared, or when `read`/`bash` are selected but hidden ("indirect", `:100-107`).
  - Every truthy custom section then overrides the same key (`:108-112`). A forced prompt wins over sections in the request, but pi still builds, diffs and persists the sections (`agent-session.js:1405-1412`).
  - `event.systemPrompt` / `ctx.getSystemPrompt()` render the options mid-chain (`runner.js:1136-1155`). `shared/src/dashboard-plugin/claude-compat.ts:79` reads it, so an accessor can be evaluated before later handlers run.
  - Handlers share one `systemPromptOptions` object per run (`runner.js:1137-1155`), and the final render runs after all `before_agent_start` handlers.
  - pi diffs structured sections and persists them as system patches in the transcript (`agent-session.js:1407-1412`).
  - The `context` hook would collapse mid-conversation system patches when it returns a changed list (`runner.js:94-107`), so it is not used.
- **Team guards.** `team-plugin/src/extension/index.ts:28-36` and `agent-teams-plugin/src/bridge/guard.ts:166-174` splice `systemPromptOptions.skills` in place.
  - **Spawn layer first.** Spawns pass `--no-skills` plus one `--skill` per granted skill (archived `2026-10-08-add-team-skill-access`). Extension-contributed skills (`resources_discover`, `resource-loader.js:339-353`) still arrive, and only the guard filter removes them.
  - **Tool guards.** They allow only listed tools: `team-plugin/src/extension/guard.ts:110-114` `PRESET_TOOLS` always; `agent-teams-plugin/src/bridge/guard.ts:105-111` only when `policy.tools` is set.
- **Kernel wiring (archived `context-manager-blackhole-fork` landed).**
  - **Imports.** `extension.ts:14-21` statically imports the chassis, registry, scopes (kb), state, injection and status, and loads only when `resolveEnabled(loadCwd ?? process.cwd())` holds (`:52`).
  - **Gate.** `chassis.ts:284-309` runs `gate()` (state resolution, epoch advance, possible `active→refused`) before dispatch.
  - **Reserved tool names.** `KERNEL_TOOL_NAMES` (`extension-points.ts:41`) reserves kernel tool names and is pinned equal to the kernel tool definitions (`extension-points.test.ts:144`).
  - **`createKernel` importers.** 22 test files and rigs import `createKernel` from `src/extension.js`, including `kb-extension/src/__tests__/helpers/kernel-rig.ts:9` and `blackhole/__tests__/fork-rig.ts:21`.
  - **Tool registration.** The kernel registers its tools in `session_start` (or the lazy first event) only when `active` (`state.ts:113-122`). A tool registered at load is active by default (`extensions.md` `defaultActive`).
  - **Async factories.** pi awaits an async extension factory (`extensions.md` "If the factory returns a Promise").
- **Injection.** `injection.ts` builds `sections.context` and the single `context-manager` message.
  - **Cue budget.** `CUE_MAX_ITEMS` 2 / `CUE_MAX_CHARS` 600, all-or-nothing per item (`:33-34,90-95`).
  - **Forced-prompt log.** A verbatim once-per-session line asserted by `pinned-forced.test.ts:36`.
- **Plugins.**
  - **Picker source.** `GetPiResourcesFn(cwd?)` defaults to the server cwd. skill-atlas builds its global scope as `result.global.skills` plus packages with `p.scope !== "local"` (`skill-atlas-plugin/src/server/inputs.ts:36-42`).
  - **Placement.** Settings pages are grouped `models | extend | workspace | security | system` (`client/src/components/settings/pages/registry.ts:17`). skill-atlas embeds into `library` and is exempt from the claim `module` field only via `THIN_WRAPPER_PLUGINS` (`client/src/__tests__/lazy-plugin-claims.test.ts:17`).
  - **Publishing.** Published bundled plugins are listed in `.github/workflows/publish.yml`.
  - **Optional context-manager.** It is an optional pi extension (`blackhole-plugin/src/server/index.ts:59` probes `isPiExtensionInstalled`).

## Goals / Non-Goals

**Goals:**
- **No kernel weight in skills-only mode.** No chassis, registry, kb, kernel state or fork module is loaded.
- **Pinned block and search follow every handler.** Both are computed after all `before_agent_start` handlers. The hint is the documented exception (D3).
- **Cache-friendly.** The pinned block is byte-stable and the hint is persisted, so no request rewrites earlier context.
- **Pure core.** Ranking and block rendering are functions of catalogue, settings and prompt.

**Non-Goals:**
- **Embedding or LLM-based ranking.** Rejected by measurement.
- **Context-aware hint for short prompts.** The floor was never calibrated for summed scores.
- **Usage-mined pins.**
- **Indexing skills into kb stores.**
- **Editing or reading project-level config from the dashboard.**
- **Allowing `skill_search` in team guards (user decision).**
- **Folding into the phase-6 plugin.**
- **Per-project enablement when the process cwd's own config leaves both flags off at load.** Same limitation as the kernel flag (D1).

## Decisions

### D1. Lazy entry: skills-only mode never loads the kernel graph (durable)
- **Context.** The feature must run while the kernel is `disabled` or `refused`. Branching inside today's `extension.ts` still loads the whole kernel graph through static imports (kb, scopes, state, registry).
- **Choice.** The package entry becomes a thin async factory, `extension.ts`. It imports only `config.ts` and `skills/*`, and resolves both flags for the load cwd:
  - **Kernel on.** It `await import("./kernel.js")` (today's `createKernel` body moved there unchanged). The chassis calls the skills bodies on `session_start`, `before_agent_start`, `turn_start` and `session_shutdown`, **after** `gate()` and the kernel's own handler, outside the gate.
  - **Kernel off, skills on.** `skills/host.ts` registers exactly one `pi.on` for each of those four hooks, plus `/context` serving `skills/status.ts` only.
  - **Both off.** Nothing is registered.

  The skills bodies are the same in both hosts and receive the session's kernel state (`disabled` in skills-only mode). The kernel's `status.ts` prints the `skills/status.ts` block in every kernel state, before its state-specific early returns.

  **Importers.** `extension.ts` exports only the default factory. Every importer of `createKernel` (22 files, listed in tasks 3.4) is rewritten to import from `src/kernel.js`; no re-export from the entry, which would pull the kernel graph back in.

  **Load gate limitation.** The load gate uses the load cwd, like the kernel flag today. A project file can turn the feature on only when pi starts in that project. Sessions in other cwds resolve per session but cannot enable a package that registered nothing. Documented, not fixed.
- **Rejected.**
  - **Branching inside the current entry.** The static imports load the kernel graph.
  - **Chassis in skills-only mode.** Loads registry and fork.
  - **Skills body before `gate()`.** Races the lazy first state and refusal epochs.
  - **A gate-exempt consumer kind in the shared registry.** Changes a contract shared with kb-extension.

### D2. Pinned block via a render-time section accessor; search bound to the options object (durable)
- **Context.** A later `before_agent_start` handler may filter the skills, by splice or by reassignment. pi copies `skills` per turn.
- **Choice.**
  - **Accessor.** When `systemPromptOptions.sections.skills` is unset, the skills `before_agent_start` body defines it as an enumerable, configurable accessor.
    - The getter renders from `systemPromptOptions.skills` read at that moment. pi's final normalise spread reads it after all handlers.
    - The setter replaces the accessor with the assigned value, so a later writer wins.
    - An earlier writer's value is left alone, and the feature does not apply that run.
    - The step-aside check (D5: catalogue size after filtering `disableModelInvocation`, and the reader state) runs on every read, before the memo.
    - Output is memoised by a content hash of the catalogue entries plus settings.
    - The getter returns `""` when step-aside applies.
  - **Search binding.** The session binds the `systemPromptOptions` object of its latest run, not the array. `skill_search` and the status read `.skills` from it at call time.
  - **Start log.** The once-per-session start log is written at the session's first `turn_start`, which pi fires after every `before_agent_start` handler of the run. The getter can run mid-chain (`event.systemPrompt`), so it never logs.
- **Rejected.**
  - **Eager strings.** Leak under the "context manager first" load order.
  - **Array binding.** Stale after a reassigning filter.
  - **Regex on the rendered prompt.** Fragile, and forced prompts are banned.
- **pi coupling.** A seam test against real pi with a later splicing and a later reassigning guard fails loudly if a pi bump renders sections before handlers finish. The `plan-pi-core-bump` checklist names it.

### D3. Hint is a persisted `before_agent_start` item computed at handler time (durable)
- **Context.** Every post-guard delivery point either breaks the provider cache or disappears from history:
  - `context` collapses system patches.
  - A transient `context_with_system` message drops the previous run's cached tail.

  A persisted `before_agent_start` message is cache-safe, but it is computed when the context manager's handler runs, which may be before a team guard's filter.
- **Choice (user decision).** The hint is computed in the skills `before_agent_start` body from `systemPromptOptions.skills` as it stands then.
  - **Content.** Up to 3 non-pinned names, no paths, at most 300 characters.
  - **Name and description only.** The hint ranks on name and description, never body snippets, so no `SKILL.md` of a skill a later guard removes is read.
  - **Kernel active.** Skills binds a message provider into the session's registry slot (like kb-extension's doctrine provider). The hint is its own item kind with its own budget, outside the 600-character cue budget, and the deferred and `injectLate` paths include it.
  - **Kernel not active.** The skills body returns that message itself.
  - **Hidden only.** On a run whose message carries a displayed onboarding item, the hint is skipped so it never shows.
  - **One emitter per state**, so there is never a second message.
  - **Guard-order leak, accepted.** With a guard registered after the context manager, the hint is computed on the pre-guard list. It may name a skill the guard hides (including extension-contributed skills in teammate sessions), and it may be sent in a run the guard trims below the step-aside size. Search, load, pinned block and counts stay post-guard. A test pins this documented behaviour.
- **Rejected.**
  - **`context` hook.** Cache collapse, verified in cycle 2.
  - **`context_with_system`.** Loses the cached tail every run.
  - **Dropping the hint.** The user chose to keep it.

### D4. Ranking is a pure in-process BM25 port of the prototype
One line: `skills/rank.ts` ports `extension-snapshot/rank.ts`.
- **Fields.** Name and description at weight 1; first 700 body characters at 0.3; +1.5 per name-token hit.
- **Scoring.** Stop words dropped; k1 1.2, b 0.75; zero-length guard.
- **Tokens.** A Unicode tokenizer (`\p{L}\p{N}`, ≥ 2 characters) replaces the prototype's Latin-only class.
- **Caching.** Per-session snippet cache.

### D5. Step aside below 30 visible skills or when pi would not render the section
One line: the feature does not apply when the visible catalogue is under `SKILLS_MIN_CATALOGUE = 30`, or when pi's own reader rule (declared reader, or selected-but-hidden `read`/`bash`) would render no skills section. The getter then returns `""` and no hint is sent.

### D6. Hint floor 6.0 is the prototype constant, calibrated before ship
One line: `HINT_MIN_SCORE = 6` (prompt-only BM25), skip prompts under 6 words, `/` prompts, expanded skill blocks (`<skill name=`) and forced-prompt runs. Task 5.6 measures the false-hint rate on the replay set and adjusts the constant before ship.

### D7. Default pinned list targets dashboard-shipped skills
One line: `DEFAULT_PINNED = ["plan-proposal", "ship-it", "ship-change", "doubt-driven-review", "scenario-design", "review-code", "systematic-debugging", "pi-dashboard", "browser"]`. Skills absent from a project are skipped; users pin their own in Settings.

### D8. `skill_search` lifecycle mirrors the kernel tools, per session
- **Registration.** Mirrors `state.ts:113-122`: `pi.registerTool(skill_search)` runs in `session_start` (or the lazy first event) only for a session whose settings enable the feature. It is never registered at load, so off sessions keep a byte-identical tool set.
- **Activation.** pi activates the newly registered tool and enforces `--tools` allowlists (`_isAllowedTool`).
- **Resume.** The tool is re-registered and active again on resume and reload. In a session that resolves off, a `skill_search` restored from its transcript is removed with the kernel's ownership check, and only when present, so pending tools are not cleared.
- **Name reservation.** A separate `SKILLS_TOOL_NAMES` list is consulted by consumer tool registration next to `KERNEL_TOOL_NAMES`, which stays unchanged.
- **Load cap.** `load` output is capped at 2000 lines / 50 KB, like `read`.

### D9. Settings plugin: library embed with module, manifest-declared tiers, merge write
- **Manifest.** `packages/skill-search-settings-plugin`, id `skill-search-settings`, `hostApi: "^2.10.0"`, `requires.piExtensions: ["@blackbelt-technology/pi-dashboard-context-manager"]`.
  - Claim `settings-section` with `module` and `placement: {kind: "embed", page: "library", title: "Skill search"}`.
  - Manifest `routeTiers` and `mcpDenylist` for its routes.
  - Listed in `piDashboard.bundledPlugins`, the client workspace dependency and `publish.yml`.
- **Routes.** `GET/PUT /api/plugins/skill-search-settings/config`, with the context-mode-settings rate limit, `preHandler: ctx.networkGuard` (as in `subagents-plugin/src/server/index.ts:73`) and manifest `routeTiers` tier `operate`.
  - **PUT.** Reads the file, 409 if it is not a JSON object, replaces `skills`, writes a pid-plus-random temp file and renames it.
  - **GET.** Returns the effective values. On a corrupt file it returns defaults with `corrupt: true` and writes nothing. It also returns `contextManagerInstalled` and whether the server env sets `PI_CONTEXT_MANAGER_SKILLS`.
  - **Optional host functions.** `isPiExtensionInstalled` and `getPiResources` are optional and may reject. Absent or rejected gives `contextManagerInstalled: null` (no notice) and an empty picker list with a `scanFailed` flag, never a 500.
- **Picker.** Global skills plus packages with `scope !== "local"`, as in `inputs.ts:36-42`. Names failing pi's `validateName` (lowercase letters, digits and `-`, ≤ 64, no edge or double hyphen) are listed disabled with the reason.

### D10. Settings snapshot and per-session state
- **Settings and state.** `resolveSkills(cwd)` runs once per session, and all skills state lives in a `WeakMap` keyed by `sessionManager`, dropped on `session_shutdown`. Config warnings are once per process per file and key.
- **Forced-prompt log.** One shared per-session latch: the kernel's injection logs its verbatim line when it delivers no `context` section. The skills body runs after it and logs its own line only when the latch is unset (skills-only mode, kernel not active, or empty kernel block).
- **Status before the first run.** `/context status` reports `catalogue: not yet bound`.

## Risks / Trade-offs

- **[Recall drops versus the full index (−8 points @3 in the replay)]** → Off by default, with a Settings switch. Hint and pins recover part of it. The dossier documents the trade-off.
- **[The hint can name a skill hidden by a guard registered after the context manager (D3)]** → Accepted by user decision. Names only. Search, load and the pinned block stay post-guard. The spawn layer already restricts team skills. Documented in `docs/context-manager.md`.
- **[A team with ≥ 30 granted skills and a tool allowlist loses non-pinned discoverability, and the model may waste a call on a blocked `skill_search`]** → Accepted by user decision. The admin can allow `skill_search` or pin skills. Documented.
- **[A pi change renders sections before handlers finish, or renames the `skills` key]** → Seam test against real pi; named in the `plan-pi-core-bump` checklist.
- **[Load gate uses the load cwd]** → Same as the kernel flag. Documented in the Settings section text and `docs/context-manager.md`.
- **[In-process `SKILL.md` reads bypass `path-containment-guard`]** → Only bound-catalogue paths are readable, output capped. Tested with a foreign path.
- **[Hint false positives]** → Calibration task before ship, ≤ 3 names, ≤ 300 characters, `hint: false`.
- **[Ranking in `before_agent_start` on every user run]** → p95 budget test (25 ms on 500 skills) in the nightly lane.
- **[Settings write races]** → Atomic rename, unique temp names. Last writer wins on `skills`.
- **[Phase-6 cutover forgets the plugin]** → Recorded in `docs/context-manager.md` and the Workflow follow-up.

## Migration Plan

- **Deploy.** Ship context-manager and the plugin together. With no `skills` key, behaviour is unchanged.
- **Enable.** Settings ▸ Library ▸ Skill search, or `{"skills": {"enabled": true}}` in `~/.pi/dashboard/context_manager.json`, or `PI_CONTEXT_MANAGER_SKILLS=1`. Applies to new sessions.
- **Roll back.** Toggle off, delete the key, or set `PI_CONTEXT_MANAGER_SKILLS=0`. Config is the only setting. Transcripts of sessions that ran with the feature keep their persisted section patches and hint messages. A resumed session after rollback receives a new patch restoring the full index.
- **Compatibility.** Old config files stay valid. With `skills` off, the kernel behaves byte-identically (Default is off scenario). The entry factory becomes async (pi awaits it). `createKernel` keeps its signature in `kernel.ts`, and all 22 importers move to it.
- **context-budget.** `packages/context-budget/src/analyze.ts:81,97` slices only `<available_skills>`. It gains a fallback that measures the `<skills>` section, so the meter reports the pinned block.

## Seams under test

- **Real pi `buildSystemPromptSections` + skills `before_agent_start` body + later guards (splice and reassign).** Catches block leaks in both load orders, earlier and later writers, step-aside incl. the hidden-reader case, forced-prompt bypass and byte stability. Misses provider payload rewrites.
- **Skills `before_agent_start` hint path (through the host handler / chassis dispatch).** Catches skip rules, cap, single message in each kernel state, the merged item when active, persistence, and the documented guard-order behaviour. Misses model behaviour.
- **`skill_search` tool `execute`.** Catches ranking, clamp, no-match, `load` boundary and cap, the reassigned-catalogue filter and read failure. Misses the model's decision to call it.
- **`rank()` (new, pure).** Catches weighting, Unicode tokens, empty descriptions and the latency budget. Misses label noise (spike kit).
- **Package entry factory for the three flag combinations (module-graph probe).** Catches that skills-only mode registers only skills hooks and `/context`, imports no kernel module, and that both-off registers nothing. Misses runtime refusal.
- **Chassis dispatch + kernel state.** Catches skills bodies after `gate()`, `skill_search` surviving refusal, activation per session, resume re-activation and the reserved name. Misses the UI.
- **`resolveSkills(cwd)` (new, pure over files).** Catches layering, env override and warn-once. Misses the snapshot (entry seam).
- **Plugin `GET/PUT` via fastify `inject`.** Catches merge write, 409, validation (pi name rules), fixed path, global-only picker, disabled invalid names, installed flag and concurrent writes. Misses UI.
- **Status and log module (`/context status` output, first-`turn_start` log line).** Catches the skills block in every kernel state, `not yet bound` before the first run, and the once-per-session line with sizes, pins and source layers. Misses the model's view.
- **context-budget `analyze()` (`packages/context-budget`).** Catches the `<skills>` fallback measuring the pinned section. Misses provider-side tokenisation.
- **Rendered Settings ▸ Library page (Playwright, docker harness).** Catches the embed placement, DEFAULT badges, chips, picker free names and inline error, notices (not installed, unknown, env override, corrupt), save through the host Save bar, keyboard operability and phone width. Misses visuals in dark theme (manual check). Replaces the earlier jsdom component seam: the L1 glob excludes `.tsx`.
