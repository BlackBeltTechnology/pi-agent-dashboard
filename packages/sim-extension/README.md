# pi-dashboard-sim-extension — Self-Improvement Memory

Records **why** a harness edit was made, **what it predicted**, and **whether it
worked** — and gives those records back to the next agent that edits the harness.
Adapted from SIM (arXiv 2611.18856); see
`docs/research/self-improvement-memory-adaptation.md`.

The harness = `AGENTS.md` (repo root), `**/.pi/skills/**`, `**/.pi/agents/**`,
`**/.pi/prompts/**`, `.pi/settings.json`, and in the agent dir (`~/.pi/agent` or
`PI_CODING_AGENT_DIR`): `AGENTS.md`, `skills/**`, `agents/**`, `settings.json`,
`pi-hermes-memory/skills/**`, `projects-memory/**/skills/**`.

## Install

Add `packages/sim-extension` (or the published package) to pi's extension list.
The dashboard UI is the separate `pi-dashboard-sim-plugin`.

## What happens in a session

- Sessions that never edit the harness see nothing: the `sim` tool is registered
  inactive and nothing is injected.
- On the first successful `edit`/`write` of a harness file (or a `skill_manage`
  write) the `sim` tool is activated, a machine-local *unlinked draft* is written,
  and the scope's records arrive once as a `sim-context` steer (framing, 8 usage
  rules, problems tiered under a 12 KB budget).
- `sim record` stores one attempt: problem, what changed, files, root-cause
  rationale and ≥ 1 prediction — `err:<tool>:<class>` (a failure that should stop
  recurring) or an oracle command that should pass (project scope only).
  Provenance (model, project, branch, pi version) and outcomes are set by the
  system, never by the model. Secrets, prompt-injection markers and machine paths
  are refused.
- Records made after a web tool call are `web-derived` and withheld until a human
  approves them. The human can also decide to keep one from agents; the latest
  decision counts. An older version of this package doesn't know that decision: it
  withholds a note that was never approved, but still delivers one that was
  approved first and kept from agents later. Known limit: detection is by tool name (`web_search`,
  `fetch_content`, `*browser*`, …); web content fetched through `bash curl` or
  read from a downloaded file is not detected.

## Outcomes

`pi-sim observe` (or the plugin's hourly worker) reads later session logs:

- **recurrence** — sessions containing the signature, N = 20 before vs after;
  `fixed` / `reduced` / `missed` / `inconclusive`;
- **oracle** — later `bash` runs of the command (`set -o pipefail; npm test 2>&1 | tee …` counts,
  `npm test || true` does not); latest run within 30 days decides. A check such as
  `npm run build && npm test` matches the same commands in the same order.

Automatic outcomes are **local evidence** (machine-local, never committed). A
manual mark (`pi-sim mark`) is a committed event and overrides them.

Sessions that an agent check ran in (`sim-job` entry) are never evidence.

## Agent checks and retries

The dashboard page can start a session for one note. It gets the job id in
`PI_EXT_SIM_JOB` and one tool, `sim_job`: `read` returns the instructions, the note
and the exact command; `suggest` (checks only, once) stores a suggested result that
the user accepts or ignores. The tool exists only in that session and process. A
retry records with `sim record` as usual; its first project record joins the note's
problem. Job files are in `<agent-dir>/sim/state/<project>/jobs/`.

## CLI

```bash
pi-sim observe [--redo]
pi-sim view [--scope project|global] [--query text] [id]
pi-sim drafts
pi-sim link <draft-id> --problem "<name or p-id>" --rationale "<root cause>" --predict err:bash:enoent [--predict "npm test"]
pi-sim dismiss <draft-id>
pi-sim mark <attempt-id> <prediction-index> fixed|reduced|missed|inconclusive
```

## On disk

| Path | Content |
|---|---|
| `<repo>/.pi/sim/attempts/*.json`, `events/*.json` | project records (commit them; immutable, merge-safe) |
| `<repo>/.pi/sim/config.json` | extra project harness globs |
| `<agent-dir>/sim/attempts|events/` | global records |
| `<agent-dir>/sim/config.json` | global globs, budget, window N, auto-observe, web tools |
| `<agent-dir>/sim/state/` | drafts, signal cache, local outcomes, agent jobs, hashes of notes recorded here (machine-local) |

`PI_SIM_TRACE=<file>` writes a JSONL trace of deliveries and reconciles.
