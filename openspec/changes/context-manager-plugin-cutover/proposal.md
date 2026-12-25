# Proposal

> Outline only. Phase 6 of the archived umbrella `openspec/changes/archive/2026-12-06-unify-context-manager` (tasks 1.6, 2.1, 2.2, 3.1, design D12, D13, D14). Specs, design and tasks are written with `plan-proposal` after the other four changes have shipped.

## Why

Once lessons, import, session search and web indexing work, the context manager can replace pi-hermes-memory, pi-blackhole and context-mode. That still needs a guided switch, one place for the settings, and evidence that the new setup is not worse than the old one.

## What Changes

- **Evaluation first.** Automatic delivery is compared with no memory and with the old packages. A delivery type that does not hold up ships turned off. The switch is offered only after this is recorded.
- **Guided switch.** A dashboard action backs up the settings, removes the three old packages after confirmation, enables the context manager and says which sessions to restart. A second action undoes it.
- **One settings plugin.** The settings of hermes, blackhole, kb, skill search and SIM move into one page. The context-mode settings plugin is removed.
- **Lesson review page.** Drafts, active, stale and muted lessons, with import and mining runs.
- **Old tool names.** `kb_*`, `memory_*`, `session_search`, `recall` and `ctx_*` stay callable for one release without being advertised to the model. The hidden `recall` alias forwards the pi-blackhole 0.6.0 parameter set: `query`, `refs`, `source`, `page` (change: adopt-pi-blackhole-0-6).
- **SIM joins the shared delivery.** Its messages count against the same budget.
- **Instructions and defaults.** Skills, `AGENTS.md` rules and recommended extensions name the new tools; `codemode` is offered during the switch.
- **BREAKING (operator):** the three old packages are removed from the recommended set.

The old packages' data is never deleted.

## To settle while planning

- Whether this is one change or several. Evaluation, settings plugin, guided switch and SIM could ship separately.
- A mockup of the settings and review page.
- What happens to automations that maintain hermes data, such as the weekly consolidation.

## Capabilities

### New Capabilities

- `context-manager-plugin`: the settings and lesson review page.
- `context-manager-cutover`: the switch, its checks and its undo.

### Modified Capabilities

- `hermes-memory-settings`, `blackhole-plugin-settings`, `kb-plugin-settings`, `skill-search-settings`, `context-mode-settings`: folded into the new plugin or retired.
- `self-improvement-memory`, `self-improvement-memory-plugin`: delivery and page move to the context manager.
- `context-retrieval-tools`: old names become hidden aliases.
- `kb-doctrine-injection`, `kb-read-discipline`: name the new tools.

The exact list is confirmed against `openspec/specs/` while planning.

## Impact

- **Code:** new `packages/context-manager-plugin`; retirement of several settings plugins; `packages/memory-eval`, `packages/sim-extension`, `packages/kb-extension`, client and server registration.
- **Operators:** pi settings change; sessions must be restarted.
- Mockup: to be made while planning.
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/settings-pi-library.mdx, plus a new migration page named while planning.
- Docs: screens
- Docs: catalog

## Discipline Skills

- `doubt-driven-review`: removing packages is hard to undo for operators.
- `security-hardening`: routes that change pi settings and accept lessons.
- `performance-optimization`: prompt size and memory use, measured before and after.
- `observability-instrumentation`: state of the switch and of each part.
- `review-code`: before commit.
