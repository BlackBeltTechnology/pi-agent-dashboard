# @blackbelt-technology/pi-dashboard-session-distiller

Offline miner that distills reusable, verified knowledge from pi session JSONL
logs. It is the deterministic engine behind the `distill-session-knowledge` pi
skill; use the skill package
[`@blackbelt-technology/pi-dashboard-distill-session-knowledge`](https://www.npmjs.com/package/@blackbelt-technology/pi-dashboard-distill-session-knowledge)
to load the discipline into a pi session, or use this engine directly as a CLI /
library.

## What it does

Walks the pi sessions for a project (newer than a persisted watermark),
segments each trajectory, and extracts five signal classes anchored on objective
outcomes:

- **fault** — a tool error that a later same-tool retry resolves (`isError` flip).
- **user_correction** — a human correction after an assistant action.
- **ask_user_decision** — a recorded human decision.
- **procedure** — an episode of >5 tool calls that ends verified-good.
- **documentation** — a recurring how-to summary.

Only patterns that recur across `>= N` sessions (default 3) are promoted. Each
promoted cluster is distilled into an artifact with provenance and a
confidence score that decays with age and model change, then routed to a sink
(`skill_manage`, `memory`, or `docs`).

## Privacy

The miner is **dry-run by default** — nothing is written until you pass
`--apply`. State (the watermark and below-threshold candidate store) is written
to `~/.pi/agent/distill-session-knowledge/` on your machine; it is never
bundled or transmitted. Distilled artifacts land only in your own local sinks
after review. The emitted plan carries slugged signatures and provenance
(session ids, model), not raw session payloads.

## CLI

```bash
# dry-run over the current project (no writes)
npx distill-session-knowledge --cwd "$(git rev-parse --show-toplevel)"

# change the recurrence threshold and emit the routing plan as JSON
npx distill-session-knowledge --cwd "$(pwd)" --n 3 --json

# persist the watermark + candidate store and print the final plan
npx distill-session-knowledge --cwd "$(pwd)" --apply --json
```

Flags: `--cwd <dir>`, `--n <k>` (recurrence threshold), `--sessions-dir <dir>`,
`--apply`, `--json`.

## Step table (`--step-table`)

A second mode extracts a **text-free feature/label table** from the session corpus — one row per tool call
(`steps.jsonl`), one per episode (`episodes.jsonl`) and a `report.md` (label densities, class balance,
per-month/model/era breakdowns, detector accuracy, behavioural-inference cells, correlations with a mandatory
"observational, not causal" disclaimer). It trains nothing and changes no agent behaviour.

```bash
distill-session-knowledge --step-table                 # dry-run: nothing persisted
distill-session-knowledge --step-table --apply         # write tables + report + incremental state
distill-session-knowledge --step-table --apply --full  # force a full re-extract
#   --min-tool-calls N (default 20)  --include-harness  --repo-root --arms-dir --sessions-root --out
```

- **Scope**: only sessions whose recorded `cwd` is this repository (incl. `.worktrees/*`). Harness arms from every
  `scripts/ab-context/arms*.json` are tagged; arms whose path is not the repo root, and `unknown-arm`
  (`.worktrees/ab-*` no manifest names), are excluded by default, while the repo-root baseline arm stays in with its label.
- **Rows hold numbers, enums and hashed path ids only** — never prompts, outputs, commands or absolute paths;
  a guard fails loudly on anything else. `pathKey` keeps path strings out of the output; it is not anonymisation.
- **Labels are derived, never repaired**: output is a pure function of (session JSONL × `extractorVersion`);
  a labelling bug is fixed by fixing the extractor and re-running. Every label carries `labelSource`
  (`direct` | `log-reread` | `behavioural` | `none`); a test verdict destroyed by a pipe is `unobservable`, never green.
- Incremental by per-file identity (path, size, mtime), keyed by version.

## Library

```ts
import { run } from "@blackbelt-technology/pi-dashboard-session-distiller/main.js";

const result = run({ cwd: process.cwd(), n: 3 }); // dry-run
console.log(result.plan);
```

## License

MIT
