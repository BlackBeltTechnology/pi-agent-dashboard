# Proposal

## Why

The rule "one task per tick" is written in `AGENTS.md` and in the `ship-it` skill, but agents still break it in long sessions, so the task list stops being a live progress view.

- **Real work:** two apply sessions on 2026-12-22 had the rule in their system prompt and broke it three times: 12 tasks in one loop, 4 in one command, and one tick inside a commit command. Their context held about 126,000 to 477,000 tokens at those moments.
- **A/B test (2026-12-23, 12 subagent runs, about 23,000 tokens each):** without the rule 6 of 6 runs ticked all 12 tasks at once together with the commit; with the rule 0 of 6 did.

The wording works in short sessions. What is missing is something that does not fade as the session grows.

## What Changes

- The `openspec-pipeline` package gains a pi extension, the **tick guard**. It is active only in projects that have `.pi/openspec-pipeline.json`.
- **Rejected before running:** an `edit` or `write` that ticks more than one task, a shell command that names several tasks to tick or ticks every open box at once, and a shell command that ticks a task and runs `git commit`. The agent is told which tasks were involved and to tick them one at a time.
- **Reported after running:** a call whose effect could not be read beforehand (for example a Python script) and that ticked more than one task. The result carries a notice. The guard never edits `tasks.md` itself.
- **Not affected:** unticking, rewording or adding tasks, creating a new `tasks.md`, git operations that bring in other people's ticks, and ticks made in the dashboard.
- **New setting** `tasks.tickGuard`: `block` (default), `warn` (never rejects, only reports) or `off`. Changing it does not require trusting the config again.
- **`ship-change` keeps working:** it closes deferred tasks in one step today. That step moves to a new `manifest defer --write` command, which ticks only tasks it has verified as deferrable and which the guard accepts. `manifest defer` also starts to honour `defer.legacyKeywords`, which it ignores today.

### Non-goals

- Rewording the existing rule. It stays as it is.
- Another A/B test for the guard. Ordinary tests can prove it.
- Checking that a ticked task is really finished.
- Reminding an agent that has not ticked for a while.

## Capabilities

### New Capabilities

- `openspec-task-tick-guard`: keeps agents to one ticked task per tool call in pipeline projects, and separates ticking from committing.

### Modified Capabilities

- `openspec-pipeline-package`: the package also registers an extension.
- `openspec-pipeline-config`: `tasks.tickGuard` joins the accepted keys and the settings that can change without new trust.

## Impact

- **Code:** `packages/openspec-pipeline/src/` (new `tick-guard.ts` and `extension.ts`; `config.ts`, `schema.ts`, `manifest.ts`), its `package.json` (`pi.extensions`) and generated `schema/openspec-pipeline.v1.json`; `knip.json` (new entry point).
- **Skills:** `ship-change` step 1d and the inline ship step of `ship-it`, each in `SKILL.md` and `SKILL.agent.md`.
- **Compatibility:** no config edit is needed. Existing trust stays valid. An older package version rejects a config that contains the new `tasks` key, so add the key only after everyone has updated.
- **Rollout:** sessions pick the extension up on reload. Every project that has a pipeline config and this package gets `block` by default.
- **Rollback:** set `tasks.tickGuard` to `off`, or revert the change. No stored data is involved.
- Docs: none - the guard acts on agents, not on the dashboard UI; the setting is documented in the package README and `docs/openspec-pipeline.md`, where the other pipeline settings live.

## Discipline Skills

- `doubt-driven-review`: the guard rejects tool calls by default in every pipeline project, so false rejections need a check before it stands.
- `review-code`: before commit.
