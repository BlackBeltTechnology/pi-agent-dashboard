# Proposal

## Why

pi puts every installed skill (name, description, path) into the system prompt on every turn. With about 190 skills per project, that block is about 88K characters (~22K tokens), 40% of a minimal request (measured with `before_provider_request` in this repo). The research dossier `docs/research/skill-search-retrieval.md` tested search-and-load as a replacement on 726 historic skill loads. Pinned skills, a per-prompt hint and keyword search together keep most of the selection quality (top-3 recall 42.0% against 49.7% for the full index in an LLM-routed replay) at a fraction of the per-turn cost. The trade-off differs per user and project, so the feature must be switchable, and off by default.

## What Changes

- **Skills feature in the context manager.** A new feature in `packages/context-manager`, gated by its own `skills.enabled` key and **independent of the kernel state**. It runs when the kernel is `disabled` or `refused`, because nothing it does overlaps pi-hermes-memory, pi-blackhole or context-mode.
  - **Skills-only mode.** When only `skills.enabled` is on, the package loads only the skills feature and `/context status`. It does not load the hook chassis, the blackhole fork, the shared registry or the kernel tools.
- **Index replaced, not removed.** When the feature is active and the session's visible catalogue has at least 30 skills and a file-reading tool:
  - **Pinned block.** The feature sets `systemPromptOptions.sections.skills` to a short pinned block: the pinned skills plus one line naming `skill_search`. It never returns a forced `systemPrompt` and never edits the rendered prompt text.
  - **Catalogue.** The block and the searchable catalogue are computed from the session's skill list as it stands after every `before_agent_start` handler, so skill filters (team guards) bind them whatever the extension load order.
  - **Step aside.** Smaller catalogues (team sessions with an exact grant set, small projects) keep pi's full index.
- **New dedicated tool `skill_search(query, limit?, load?)`.**
  - **Lifecycle.** Registered whenever the skills feature is active, outside the kernel's tool lifecycle. This departs on purpose from the umbrella's four-tool target (`unify-context-manager`): a tool that must exist while the kernel is refused is not a kernel tool.
  - **Ranking.** Runs in process over name, description and a body snippet. No store, no kb query worker.
  - **Loading.** `load` reads only catalogue entries.
- **Per-prompt hint.** On each user run, the prompt is ranked against the catalogue.
  - **Content.** Up to 3 likely, non-pinned skill **names** (no paths), sent as a hidden, persisted item of the single `context-manager` message (its own budget, outside the cue budget).
  - **Guard order.** Computed when the context manager's handler runs, so a guard registered after it may hide a skill the hint names. Search and load stay post-guard (accepted trade-off, see design D3).
  - **Switch.** Can be turned off.
- **Pinned set: built-in default list, overridable.** `skills.pinned` replaces it. Names not installed in a session are skipped. The existing config precedence applies (`PI_CONTEXT_MANAGER_SKILLS` env for `enabled`, then `<cwd>/.pi/dashboard/context_manager.json`, then `~/.pi/dashboard/context_manager.json`), so pins can differ per project. Settings are fixed per session at its start; like the kernel flag, the feature loads only when the folder pi starts in enables it.
- **New settings plugin `skill-search-settings-plugin`.** A settings section embedded in the Settings ▸ Library page (next to Skill Atlas), following the `context-mode-settings-plugin` route pattern:
  - **Controls.** The `skills.enabled` toggle, pinned-skill chips picked from the global skills the server already enumerates, and the hint switch.
  - **Notices.** "new sessions only", static precedence text (project file, env var, load cwd), a notice when the server env sets `PI_CONTEXT_MANAGER_SKILLS`, and a notice when the context manager extension is not installed.
  - **Write route.** Fixed path; merges only the `skills` object into `~/.pi/dashboard/context_manager.json`; never touches the kernel's `enabled` or other keys.
- Docs: mobile-sharing-settings/settings-pi-library.mdx (Skill search section on the Library settings page).
- **Mockup.** `mockups/2026-12-10-skill-search-settings` (in this change), with the UX plan in `mockups/ui-plan.md`; accepted 2026-12-10.
- **Status.** `/context status` reports the skills feature state, catalogue size, pinned count and hint setting.
- **No BREAKING changes.** Default `skills.enabled: false` keeps today's full index.

## Capabilities

### New Capabilities
- `context-skill-search`: search-only skill catalogue in the context manager. Covers:
  - feature gating, per-session settings and the step-aside rule
  - the `sections.skills` pinned block and the post-guard catalogue
  - the `skill_search` tool contract (ranking, limits, `load`, no-match result)
  - the per-prompt hint and its delivery
  - the pinned-set defaults and override
- `skill-search-settings`: the dashboard settings plugin. Section placement, fixed-path merge-write route with validation, effective-value and override display, pinned-skill picker, "new sessions only" notice.

### Modified Capabilities
- `context-manager-runtime`:
  - The `enabled` resolution gains skills-only mode: only the skills feature and `/context` load.
  - The refused state exempts the skills feature.
  - `/context status` reports the skills feature.

## Impact

- **Code:**
  - `packages/context-manager/src/`: a new `skills/` module (settings, ranker, section, tool, hint, skills-only subscription), call sites in `extension.ts` and `chassis.ts`, an extended `config.ts` and `status.ts`, and the shared forced-prompt log latch in `injection.ts`.
  - New package `packages/skill-search-settings-plugin/` (client section, server routes, manifest, i18n, tests).
  - `packages/context-manager/src/extension.ts` becomes a thin async entry; today's kernel body moves to `kernel.ts` (loaded by dynamic import only when the kernel flag is on). The 22 importers of `createKernel` (context-manager tests, the blackhole fork rig, `kb-extension`'s kernel rig) move to `kernel.js`.
  - `packages/context-budget/src/analyze.ts` measures the `<skills>` section when no `<available_skills>` block exists.
  - Host wiring for a bundled plugin: `packages/server/package.json` `piDashboard.bundledPlugins`, the `packages/client` workspace dependency for the generated plugin registry, manifest `routeTiers`/`mcpDenylist` and `hostApi ^2.10.0`, `.github/workflows/publish.yml`. Root vitest and workspace registration.
- **Config:** new optional `skills` object in `context_manager.json` (`enabled`, `pinned`, `hint`). Absent means off. Old files stay valid.
- **Prompt and tools:** the skills section shrinks from about 88K to about 1–2K characters when on; one added tool declaration.
- **Interactions:**
  - Team guards (`team-plugin`, `agent-teams-plugin`) still decide visibility, and the feature reads their result.
  - `team-plugin` always, and `agent-teams-plugin` when a team sets a tool allowlist, deny `skill_search`. Teammate sessions with fewer than 30 granted skills keep the full index; a team with a larger grant set and a tool allowlist would see the pinned block but not reach `skill_search` (accepted trade-off, see design).
  - In-process `load` reads only catalogue paths, so the catalogue boundary is the security boundary.
  - `add-context-breakdown-view` should count the rendered skills section.
- **Sequencing:** `context-manager-blackhole-fork` is archived and its chassis growth is in `extension.ts`/`chassis.ts`; this change builds on that code.
- **Phase 6 debt:** the phase-6 `context-manager-plugin-cutover` change (not yet drafted) must fold `skill-search-settings-plugin` into the unified `context-manager-plugin`. The debt is recorded in `docs/context-manager.md`.
- **Rollback:** set `skills.enabled: false` (or remove the key). The config is the only setting; transcripts of sessions that ran with the feature keep their section patches and hint items, and a resumed session receives a patch restoring the full index.
- **Docs:** `docs/context-manager.md` gains a skills section; the research dossier is linked as evidence.

## Discipline Skills

- `security-hardening`: the catalogue is the boundary for in-process `SKILL.md` reads; team-policy filtering must hold whatever the hook order (pinned block and hint); the settings route writes a shared config file.
- `performance-optimization`: ranking runs on the first model call of every user run, which is a latency path; the body-snippet cache and catalogue size need a budget.
- `observability-instrumentation`: new tool and feature state, reported through `/context status` and `[context-manager]` logs.
- `doubt-driven-review`: the tool name `skill_search` and the config keys become a public surface that phase 6 inherits.
- `review-code`: before commit.
