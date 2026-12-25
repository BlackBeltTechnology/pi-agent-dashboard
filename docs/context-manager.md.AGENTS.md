# context-manager.md — index

Pull-only condensed map. Source: `docs/context-manager.md`.

Kernel: `PI_CONTEXT_MANAGER`/`context_manager.json` flag (default off). States disabled/refused/active. Hook chassis, registry, pinned `context` section. `context_search`/`context_get`. `/context status` (read-only). Floor calibration (`eval/calibrate-floor.ts`). Lessons pass lock. See change: context-manager-kernel.

Skill search (opt-in, `skills.enabled` / `PI_CONTEXT_MANAGER_SKILLS`): `## Skill search`. D1 lazy entry: `extension.ts` async factory, kernel graph loads only when kernel flag on. Load-cwd gate limitation. `skills` keys (`enabled`/`pinned`/`hint`), layered env→project→global→default. D2 render-time accessor on `sections.skills` (`skills/section.ts`), options-object binding, forced-prompt latch (`skills/latch.ts`). D3 per-prompt hint (`skills/hint.ts`): persisted `before_agent_start` item `skills-hint`, name+description ranking, ≤3 names / ≤300 chars, one emitter per kernel state, guard-order leak accepted (E34). See change: add-context-manager-skill-search.

Fork section (pi-blackhole v0.6.0, commit `daea673c`, `packages/context-manager/src/blackhole/`):
- Provenance: `FORK.md` (LOC table, drop list, upstream-delta table 64 paths, re-base procedure), per-file headers, `NOTICE`. History: first import v0.5.20 (`72f1d646`); re-based v0.6.0. Next re-base v0.6.1 (GitHub only, not on npm). devDependency `pi-blackhole@0.6.0`. Dropped ~10.7k LOC, kept ~32k LOC.
- `recall` tool + `/context recall`: both run `runRecall`, same grammar, budget `recallResponseMaxChars`. Params `query`/`refs`/`source`/`page` (`expand`/`mode`/`scope` ignored). Command form `/context recall [#refs...] [query] [source:file] [page:N]`. Ref grammar `#N`/`#N-M`/`#N:text`/`#N:path`/`mN` alias/12-hex id; leading refs + query = scoped search with lineage fallback. Live-context entries omitted, count reported; all live → teaching note; undeterminable → fail open. Detection = pi `buildSessionProjection()` + retained-output replay (`core/context-window.ts`); future `context` consumer that drops messages must extend it. Regex budget 75 ms (`node:vm`) / 512 chars (`core/regex-budget.ts`), over limit → literal search. Summaries render `[mN @ #…]` aliases.
- Observer: persisted `role: "system"` entries skipped (`om/serialize.ts`), not counted toward threshold nor no-usage token estimate (`om/ledger/progress.ts`).
- Rollback: one-way re-base. Back to v0.5.20 after 0.6.0 sessions → delivers leading system entry, rejects 0.6.0 coverage markers, re-observes whole history (LLM cost + duplicates), `mN` aliases unresolvable.
- Commands: `/context compact|memory [on|off|cleanup]|recall|export`, `--context-export`. `/blackhole configure|settings|changelog` dropped. `memory off|on` per-session, never writes config.
- Config/state: upstream-compatible (files, env, `om.*` entries). Fork never writes config. Switch either direction keeps observations.
- Compaction modes: `midRunCompaction` `off` → `agent_before_settle` draft; `resume` → also `turn_end`; `pause` → `ctx.compact()`. Non-persisted → boundary draft. Manual/overflow → `session_before_compact`, same builder.
- Vendored `prepareCompaction` in `pi-vendor/`. `preparation-parity.contract.test.ts` = drift guard on every pi bump.
- Bridge synthesizes `session_compact` for boundary compactions (`UsageDrain.peekCompactions`/`flushCompactions`). No `reason` → no badge, no latch.
- blackhole-plugin: `requires.piExtensions` still lists `pi-blackhole`; installed check also accepts context-manager package.
- Dashboard subagent children never boundary-compact. `subagentMemory` default `"off"`.
- New chassis hooks, `registerConsumer`, extension points `registerTool`/`registerSubcommand` (`src/extension-points.ts`).
- Type-check split: `npm run lint` also runs `scripts/tsc7-context-manager.mjs`. Ported upstream tests carry `// @ts-nocheck`.

See change: context-manager-blackhole-fork. See change: adopt-pi-blackhole-0-6.
