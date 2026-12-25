## Why

The context-manager forks pi-blackhole at **v0.5.20**
(`packages/context-manager/src/blackhole/FORK.md`). Upstream released
**v0.6.0** on 2026-12-15: 17 commits, 64 files, +8.6k/−1.7k lines. `FORK.md`
still says "No newer release exists". What the release brings:

- **Rebuilt `recall` surface:** `query`, `refs`, `source` and `page`. Refs use
  the grammar `#N`, `#N-M`, `#N:text`/`#N:path`, sticky `mN` aliases and
  12-hex ids. It adds scoped search with lineage fallback and reranks hits
  by per-block term coverage. The old `expand`, `mode`, `scope`, `context`
  and `touched` parameters are removed. This is a breaking change to the
  fork's `recall` tool schema, but no consumer outside the fork uses those
  parameters.
- **Recall refuses live context:** entries already in the model's current
  window are omitted. It fails open if the window cannot be determined.
- **Compaction summaries render sticky `mN` aliases** with source anchors
  (`[m12 @ #30,#420-422]`).
- **Observer fix (#222):** pi's persisted `role: "system"` entries no longer
  count toward thresholds and are no longer delivered to the observer. A
  large system prompt used to fire the observer on the first small exchange.
- **Compaction host-discovery fix (#225):** lives in
  `om/inline-compaction.ts`, which the fork dropped.

Staying on 0.5.20 keeps the observer bug and a recall API that diverges from
the upstream other pi users run. It also breaks the fork's
upstream-compatibility guarantees: specs `observational-memory` and
`boundary-compaction` promise state and details compatibility with the
version the fork tracks.

## What Changes

- Re-base the fork on upstream tag `v0.6.0`:
  - Port the 32 modified kept files (21 sources, 11 tests/fixtures) and the
    5 new source files
    (`core/context-window.ts`, `core/recall-refs.ts`,
    `core/recall-service.ts`, `core/source-anchors.ts`,
    `om/ledger/aliases.ts`).
  - Delete `core/recall-scope.ts`.
  - Port the new and modified upstream tests, and drop the two removed ones.
  - Keep every fork modification listed in `FORK.md` (`.js` imports, no
    config writes, provider-streams key, `/context` subcommand binding).
- Move every forked-file header to `v0.6.0` (267 files) and update `NOTICE`,
  the `FORK.md` LOC table, kept total, test-port list and the count
  constants in `provenance.test.ts`.
- Rewrite `recall-parity.contract.test.ts` to query compacted history:
  live entries are now refused by design.
- Upstream `v0.6.1` exists on GitHub only, not on npm. It is recorded in
  `FORK.md` as the next re-base.
- `FORK.md` gains an upstream-delta table, enforced by `provenance.test.ts`:
  one row per upstream path changed since 0.5.20 (all 64, docs included),
  with its disposition. The `inline-compaction.ts`
  changes (#225) are recorded as not applicable, because the fork has no
  inline-compaction monkeypatch.
- Bump the `pi-blackhole` devDependency (compatibility tests only) to
  `0.6.0`. It needs a `minimumReleaseAgeExclude` entry only if it is still
  inside the release-age window.
- `/context recall` keeps its name and moves to the shared recall service
  and grammar.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `observational-memory`:
  - Provenance now names v0.6.0 and requires an upstream-delta record.
  - Config and state compatibility is with v0.6.0.
  - `recall` follows the v0.6.0 surface.
  - New: the observer ignores pi's system-prompt entries.
- `boundary-compaction`: the summary and details compatibility target moves
  to v0.6.0.

## Impact

- Files:
  - `packages/context-manager/src/blackhole/**` (ported sources and tests,
    `FORK.md`, `__tests__/upstream-test-list.ts`, `__tests__/provenance.test.ts`
    header pattern)
  - `packages/context-manager/NOTICE`
  - `packages/context-manager/package.json` (devDependency),
    `pnpm-lock.yaml`, possibly `pnpm-workspace.yaml`
  - `packages/context-manager/src/blackhole/AGENTS.md` and the per-file
    sidecars
- Agent-visible behaviour:
  - The `recall` tool schema and output format change.
  - Compaction summaries carry `mN` aliases.
  - The observer fires later in sessions with large system prompts.
  - Old hex summaries stay resolvable.
- Interop: sessions must remain readable both ways between the fork and
  upstream v0.6.0 (pending, cooldown, `om.*` entries, compaction `details`).
- Related: `context-manager-plugin-cutover` (active, outline only) plans
  `recall` as a hidden alias. A task here adds a note to its proposal: the
  alias forwards the 0.6.0 parameter set.
- Docs: none - no end-user docs-site page documents `recall` (the only
  "recall" hit, `chat/composer-shortcuts.mdx`, is prompt history). The
  developer doc `docs/context-manager.md` (fork version, `/context recall`
  grammar, rollback note) is updated via DocScribe.
- Mockup: skipped — agent-facing tool and memory pipeline; no dashboard UI
  changes.

## Discipline Skills

- `doubt-driven-review`: a large upstream port into a modified fork. Its
  compatibility guarantees are the risk.
- `security-hardening`: `recall-service.ts` parses model-supplied refs and
  regexes.
- `performance-optimization`: recall now builds a full-session projection
  and reranks on every call; latency is measured before and after.
- `systematic-debugging`: on a parity test mismatch, root-cause it instead
  of patching expectations.
- `review-code`: before commit.
