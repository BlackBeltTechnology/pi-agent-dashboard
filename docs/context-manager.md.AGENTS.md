# context-manager.md — index

Pull-only condensed map. Source: `docs/context-manager.md`.

Kernel: `PI_CONTEXT_MANAGER`/`context_manager.json` flag (default off). States disabled/refused/active. Hook chassis, registry, pinned `context` section. `context_search`/`context_get`. `/context status` (read-only). Floor calibration (`eval/calibrate-floor.ts`). Lessons pass lock. See change: context-manager-kernel.

Skill search (opt-in, `skills.enabled` / `PI_CONTEXT_MANAGER_SKILLS`): `## Skill search`. D1 lazy entry: `extension.ts` async factory, kernel graph loads only when kernel flag on. Load-cwd gate limitation. `skills` keys (`enabled`/`pinned`/`hint`), layered env→project→global→default. D2 render-time accessor on `sections.skills` (`skills/section.ts`), options-object binding, forced-prompt latch (`skills/latch.ts`). D3 per-prompt hint (`skills/hint.ts`): persisted `before_agent_start` item `skills-hint`, name+description ranking, ≤3 names / ≤300 chars, one emitter per kernel state, guard-order leak accepted (E34). See change: add-context-manager-skill-search.

Fork section (pi-blackhole v0.5.20, commit `72f1d646`, `packages/context-manager/src/blackhole/`):
- Provenance: `FORK.md`, per-file headers, `NOTICE`.
- Commands: `/context compact|memory [on|off|cleanup]|recall|export`, `--context-export`. `/blackhole configure|settings|changelog` dropped. `memory off|on` per-session, never writes config.
- Config/state: upstream-compatible (files, env, `om.*` entries). Fork never writes config. Switch either direction keeps observations.
- Compaction modes: `midRunCompaction` `off` → `agent_before_settle` draft; `resume` → also `turn_end`; `pause` → `ctx.compact()`. Non-persisted → boundary draft. Manual/overflow → `session_before_compact`, same builder.
- Vendored `prepareCompaction` in `pi-vendor/`. `preparation-parity.contract.test.ts` = drift guard on every pi bump.
- Bridge synthesizes `session_compact` for boundary compactions (`UsageDrain.peekCompactions`/`flushCompactions`). No `reason` → no badge, no latch.
- blackhole-plugin: `requires.piExtensions` still lists `pi-blackhole`; installed check also accepts context-manager package.
- Dashboard subagent children never boundary-compact. `subagentMemory` default `"off"`.
- New chassis hooks, `registerConsumer`, extension points `registerTool`/`registerSubcommand` (`src/extension-points.ts`).
- Type-check split: `npm run lint` also runs `scripts/tsc7-context-manager.mjs`. Ported upstream tests carry `// @ts-nocheck`.

See change: context-manager-blackhole-fork.
