# Proposal: add-self-improvement-memory

## Why

The harness — root `AGENTS.md`, `.pi/skills`, `.pi/agents`, global
`~/.pi/agent/` skills and settings — is edited constantly (~268 commits to
root `AGENTS.md` / `.pi/skills` / `.pi/agents` since 2026-01-01). Nothing records
*why* an edit was made, *what it was expected to fix*, or *whether it worked*,
and under which project/model. When the model or project changes, edits are
kept or reverted blind. SIM (arXiv 2611.18856) shows that recording root cause +
edit + predicted-vs-observed outcome + provenance for the harness *editor* beats
both harness-only and root-cause-only continuation in all 10 cross-dataset and
cross-model settings. Research and mapping:
`docs/research/self-improvement-memory-adaptation.md`.

## What Changes

- **New `packages/sim-extension`** (pi extension, standalone; not part of
  `unify-context-manager` yet):
  - Stores Self-Improvement Memory at two scopes: global
    `~/.pi/agent/sim/` and project `<repo>/.pi/sim/` (team-shared via git).
    Every write is a new immutable JSON file and problems are derived from a
    hash of their normalised name, so concurrent sessions and git merges never
    conflict. Identity, atomic-write and scrub conventions follow
    `unify-context-manager` D4; its poisoning controls are adapted (design
    D8: imperative harness rules are allowed, injection markers, secrets and
    unreviewed web-derived content are not).
  - One model-facing tool `sim` (actions `record`, `view`), kept out of the
    active tool set until the session first edits a harness file. No model
    action can write an outcome.
  - Detects edits to harness files (project and global) and delivers the
    relevant SIM entries plus usage rules to that session only, as one steer
    message per scope per compaction epoch. Sessions that never edit the
    harness get no tool declaration and no injection.
  - Every harness edit creates a machine-local unlinked draft, resolved when a
    `sim record` lists the path; leftovers go to plugin review.
- **Outcome observation** for recorded predictions, run outside pi sessions
  (plugin worker job or `pi-sim observe` CLI). Automatic outcomes stay
  machine-local ("local evidence"); only manual outcomes are shared. Sources:
  - online recurrence of a predicted failure signature (`err:<tool>:<class>`,
    built on `packages/session-distiller` readers) in later sessions;
  - hard oracles (tests, `kb dox lint`, e2e) seen as later command results in
    transcripts;
  - manual marking in the plugin.
- **New `packages/sim-plugin`** (dashboard plugin): problem browser with
  per-problem attempt timeline, provenance chips (project/model), prediction
  hit rate, pending-observation queue, unlinked-draft review, withheld-attempt
  review, manual outcome marking, revert, merge, and settings (harness globs,
  delivery budget, observation window).
- **Out of scope (follow-up `add-sim-backfill`, gated on a spike):** mining
  historical harness commits + sessions into `backfilled` attempts.
- **Out of scope:** merging SIM into `packages/context-manager`; the offline
  `scripts/ab-context` battery as an evaluator.

## Capabilities

### New Capabilities

- `self-improvement-memory`: two-scope store of harness problems and attempts
  (rationale, predictions, provenance), the `sim` tool, harness-edit detection,
  scoped delivery to harness-editing sessions, unlinked-edit capture, merge and
  poisoning controls.
- `self-improvement-observation`: turning predictions into observed outcomes —
  recurrence scan over later sessions, oracle results, manual marks, and the
  pending → observed lifecycle.
- `self-improvement-memory-plugin`: dashboard surfaces for browsing, reviewing
  and configuring SIM at global and project scope.

### Modified Capabilities

(none)

## Impact

- New packages: `packages/sim-extension`, `packages/sim-plugin` (workspace
  entries, `AGENTS.md` per package, README).
- Depends on `packages/session-distiller` (JSONL reader, trajectory pairing;
  exports its private `errorClass`), `packages/shared` (checkout roots, cwd
  admission, and a new `secret-patterns.ts` extracted from the private
  `packages/memory-eval/src/scrub.ts`, which keeps identical rules) and, when
  present, `packages/untrusted-content-guard` (content scan).
- New on-disk state: `~/.pi/agent/sim/`, `<repo>/.pi/sim/` (committed),
  machine-local observation state under `~/.pi/agent/sim/state/`.
- New server routes under `/api/sim/*` (plugin server), registered in
  `packages/shared/src/route-tiers.ts`.
- No change to existing tools, hooks, or memory stores. Coexists with
  pi-hermes-memory, kb-extension and context-mode.
- Later migration target: `packages/context-manager`
  (`unify-context-manager` D4/D12). Needs a conversion script and a decision
  on folding the `sim` tool and its delivery policy into D5/D6.

## Discipline Skills

- `security-hardening` — project `.pi/sim/` is team-shared and injected into
  agent context: supply-chain / prompt-injection surface (write-time screen,
  trust flags, data framing).
- `performance-optimization` — the recurrence scan walks thousands of session
  JSONL files; needs a watermark and a bounded window.
- `observability-instrumentation` — the background observation job needs
  visible progress and outcome counts.
- `doubt-driven-review` — the on-disk record format becomes a durable,
  git-shared contract that the later context-manager migration must read.
