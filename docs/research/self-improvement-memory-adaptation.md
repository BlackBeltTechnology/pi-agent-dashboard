# self-improvement-memory-adaptation — Research

Research artifact. Question: adapt SIM (Self-Improvement Memory, arXiv 2611.18856, Yu et al., Google Cloud AI / Penn State, Nov 2026) to pi-dashboard at global + project level. Verdict: YES as separate pi extension + dashboard plugin first (`packages/sim-extension`, `packages/sim-plugin`); fold into unified context-manager later. This doc = research snapshot only. Follow-up change implemented + archived: `openspec/changes/archive/2026-11-29-add-self-improvement-memory`, shipped as `packages/sim-extension` + `packages/sim-plugin`; its `design.md` is authoritative for the shipped shape. Where doc and design.md disagree, design.md wins.

## What SIM is (facts from paper)

- Setting CRSI (Continual Recursive Self-Improvement): continue harness optimization when benchmark changes (cross-dataset, policy fixed) or policy model changes (cross-model, benchmark fixed). Requires shared executable harness interface.
- Harness RSI loop (Meta-Harness style): N rounds; evaluator runs harness H_t on evolve set → feedback F_t; proposer P generates k candidates; selector S screens + picks (weighs performance, complexity, domain specificity, regression risk). Experiments N=10, k=5.
- SIM = memory for the OPTIMIZER (proposer+selector), not for the task-solving policy.
- Entry m_i = (c_i, [(a_ij, o_ij, p_ij)]): c = root-cause hypothesis (e.g. premature completion); a = modification + rationale; o = predicted and observed task outcomes; p = provenance (domain, benchmark, policy, round).
- Predictions of which tasks an edit fixes recorded BEFORE evaluation, checked after.
- Read: full SIM in proposer system prompt; selector reads same. No retrieval, no truncation.
- Write: each proposal cites existing root cause or names new one; proposer itself decides match, no similarity model; choice saved in round change manifest before evaluation. Only selected candidate recorded, incl. regressions/failed predictions. Append to cited problem or create new entry; earlier attempts preserved. No accepted edit → memory unchanged. Identical root-cause text → deterministic merge; `aliases` keeps merged ids (e.g. P6→P5).
- Stored format (one JSON per run): `{next_id, carried_from{arm,domain,into}, aliases{}, problems[]}`; problem `{id, name, opened_round, attempts[]}`; attempt `{round, sample, accepted, backfilled, what, files, predicted, fixed, missed, passed, total, domain}`.
- Prompt guidance (8 rules): treat entries as prior experience, free to choose different edit; check domain/benchmark/model behind each entry; start with existing diagnosis if it explains current failure; reuse rationale + reassess edit after benchmark/model change; revise/replace/override modification on new evidence; revisit tested direction only with new evidence; new problem entry when no diagnosis fits; weight task-specific evidence more in similar settings, less when both benchmark and model change.
- Conditions compared: Cold Start (H0, ∅), Harness Transfer (H_S, ∅), Problem-Only Memory (H_S, root causes only), Full SIM (H_S, M_S).
- Results: Full SIM beats harness-only and root-cause-only in 6 cross-dataset + 4 Opus→Gemini cross-model settings; beats both in all 10 settings; root-cause-only effects mixed. 10 independent coding source runs: SIM improves 9/10, mean +2.36 points vs harness-only, p=0.003.
- Key takeaway: value = predicted-vs-observed outcomes + provenance, not root cause alone.
- Limitations (paper): repeated runs only in coding; compatible harness interfaces; optimizer planning/search fixed.
- Cost: coding round ≈ 4 h (1.7 h eval, 34 min candidate sampling).

## Mapping onto repo

| SIM concept | pi-dashboard |
|---|---|
| Harness | global `~/.pi/agent/` (AGENTS.md, skills, agents, settings); project root+dir `AGENTS.md`, `.pi/skills`, `.pi/agents`, `.pi/lessons` |
| Policy model | session model (roles / model switch); pi version bump (`bump-pi-version` skill) |
| Cross-dataset CRSI | global harness edit carried project A → project B |
| Cross-model CRSI | role/model switch |
| Optimizer | session editing harness files (`skill_manage`, AGENTS.md/SKILL.md edits), `scripts/ab-context` experiments, future lesson miner |
| Evaluation F_t | gap; paper has benchmarks — see chosen signals below |

Chosen signals (user decision):
- online recurrence — predicted failure signature `err:`/`cmd:`/correction stops recurring in next N sessions, via `packages/session-distiller` `Candidate.signature` + `cluster.ts`.
- hard oracles — tests / `kb dox lint` / e2e.
- manual mark in plugin.
- offline `scripts/ab-context` battery NOT selected for v1.

```mermaid
graph TD
  Harness[Harness<br/>AGENTS.md skills agents settings] -->|configures| Policy[Policy<br/>session model]
  Policy -->|drives| Sessions[Sessions + oracles<br/>tests kb dox lint e2e]
  Sessions -->|emits| Outcome[Observed outcome<br/>recurrence / oracle pass]
  Outcome -->|sim_observe| SIM[(SIM store)]
  Optimizer[Optimizer<br/>harness-editing session] -->|cites or opens problem<br/>+ prediction pre-eval| SIM
  SIM -->|injected on harness edit| Optimizer
  Optimizer -->|edits| Harness
```

## SIM vs lessons (unify-context-manager)

- `openspec/changes/unify-context-manager` D4 lessons = memory for task-solving policy (cue-fired cards).
- SIM = memory for harness editor. Different consumer.
- Paper ablation: collapsing to root-cause-only loses gain → `failures.md`/hermes ≈ root-cause-only.
- Reuse D4 identity (`git rev-parse --git-common-dir` fallback `realpath(cwd)`), atomic temp+rename write convention, scrub conventions, D4 poisoning controls (project `.pi/sim/` team-shared via git = supply-chain vector). Format differs: SIM stores JSON (`attempts/<aid>.json`, `events/<eid>.json`), not frontmatter markdown. Migration from D4 lessons needs a conversion script.
- Later: SIM becomes own scope inside `packages/context-manager`; plugin merges into `context-manager-plugin` (D12).

## Proposed shape (v1)

First sketch superseded. Authoritative shape: `openspec/changes/archive/2026-11-29-add-self-improvement-memory/design.md` (D1–D9). Deltas vs first sketch:

- One model-facing tool `sim` (actions `record`, `view`), not three. Registered `defaultActive:false`; activated on first harness edit via `pi.setActiveTools`. No `observe` action — agent never writes outcomes.
- Delivery = `sendMessage` steer `customType:"sim-context"`, `triggerTurn:true`, once per scope root per compaction epoch. State derived from transcript (`buildContextEntries`/`getBranch`); no state file.
- Store = immutable JSON files `<scope-root>/attempts/<aid>.json` + `events/<eid>.json`. Problem id = `p-` + sha1(normalised name). No problem files. Conflict-free under git merges.
- Automatic outcomes machine-local (`<agent-dir>/sim/state/<project-key>/outcomes/`), labelled local evidence. Only manual outcomes committed.
- Observer runs outside pi sessions: plugin-server worker or `pi-sim observe` CLI. Perf budget: first run ≤ 15 min (~6,100 JSONL), incremental ≤ 30 s, `/api/health` p95 < 500 ms during run.
- Signatures `err:<tool>:<errorClass>` from every failed tool result (recovered or not). Oracle = token-exact command match with exit-status rules.
- Harness globs include package skills `**/.pi/skills/**`. DOX `AGENTS.md` excluded.
- Planning: 6 doubt-driven-review cycles (Claude + cross-model `@propose-review-1`), `test-plan.md` 71 scenarios (69 automated), runtime probes first in `tasks.md` §1.

## Deferred observation vs backfill

Deferred observation (forward): required anyway — recurrence signal = scan sessions after edit.

```mermaid
graph LR
  Edit[Edit + prediction<br/>recorded live] --> Queue[Pending queue]
  Queue -->|after N sessions / idle job| Scan[Recurrence scan]
  Scan --> Mark[fixed / missed / pending]
```

Backfill (history): worth it, scoped.
- Repo numbers (2026-11): ~268 commits since 2026-01-01 touching root `AGENTS.md` / `.pi/skills` / `.pi/agents`; ~6,100 local session JSONL.
- Empty SIM = paper's Harness Transfer baseline (lost every setting). Paper schema already has `backfilled` flag.

| Field | Recoverable |
|---|---|
| edit (what/files) | ✅ exact from git diff |
| rationale | ✅ mostly (commit msg, OpenSpec proposal Why, editing session) |
| provenance | ✅ exact (session JSONL + commit) |
| problem addressed | ⚠️ LLM-inferred, review |
| observed outcome | ⚠️ noisy (recurrence before/after commit date, CI history) |
| prediction | ❌ unrecoverable (hindsight-contaminated) |

- Rule: backfilled attempts → `backfilled: true`, empty `predicted`, excluded from prediction hit-rate calibration.
- Cost control: edit-anchored (walk harness commits, pull failure signatures in window around commit date), not session-first; reuse `session-distiller` stage 1; LLM only to name root cause per edit (~268 calls); review queue, auto-accept off (unify-context-manager D10 spike: ~1 in 10 cards invented details, usable 8/10); outcome = counts + confidence, never "proven"; backfill only problems recurring ≥2 with attributable edit.
- Spike gate: ~20 harness commits; if <~30% yield usable before/after signal → backfill records edit+rationale+provenance only, outcome `unknown`.

## Risks

- Observed outcome noisy/sparse: concurrent edits, task-mix drift between windows.
- Unbounded SIM growth; paper never truncates; prompt budget.
- Poisoning: team-shared `.pi/sim/` via git.
- Gaming: agent learns what counts as fixed; predictions written vaguely.
- Overlap with lesson miner → share session-distiller stage, keep separate stores.

## Open threads

1. Signature vocabulary for predictions (reuse `session-distiller` signatures vs D4 entity prefixes `err:`/`cmd:`/`path:`).
2. Injection trigger set: which paths count as harness (global vs project).
3. Global-scope provenance: which projects/models a global edit was observed under.
4. Migration into context-manager scope.
5. Optional later: `scripts/ab-context` battery as offline evaluator.

## Related

- `docs/research/agent0-self-evolving-loop-adaptation.md`
- `docs/research/unified-context-manager-exploration.md`
- `docs/research/context-injection-ab-test.md`
- `openspec/changes/unify-context-manager/design.md` (D4, D10, D12)
- `openspec/specs/cross-session-distillation/spec.md`
- `packages/session-distiller/src/` (`cluster.ts`, `signals.ts`)
- Source: https://arxiv.org/html/2611.18856v1
