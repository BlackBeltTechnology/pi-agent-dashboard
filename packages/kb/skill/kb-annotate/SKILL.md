---
name: kb-annotate
description: 'Stage typed entities/relations into the kb: frontmatter via @fast subagents, then hand the diff to the user to approve. Use on "annotate the docs", "build the knowledge graph", "run kb annotate", "promote this vocabulary term". The model only proposes; a human approves; indexing stays zero-LLM.'
---

# kb-annotate — stage typed graph edges from prose (never approves)

`kb annotate` is the **enrichment plane** of `@blackbelt-technology/pi-dashboard-kb`. It is the only
place a model is ever called. It writes `status: proposed` items into each file's machine-managed `kb:`
frontmatter block. `kb index` stays deterministic: a proposed item is inert, an approved item is emitted
only after the indexer re-validates vocabulary, tier and domain/range. **This SKILL never runs
`kb annotate approve|reject`** — approval is the user's decision, read from a git diff.

## When to Use

- The user wants concept / dependency edges mined from prose into the KB graph.
- The user wants to review or curate the open-world vocabulary queue (`kb ontology review`).
- Not for lessons (`.pi/lessons/`): they are written deterministically and are never annotated.

## Preconditions

1. `annotation.enabled` is `true` and `annotation.paths` lists the globs you may send to a model
   (`.pi/dashboard/knowledge_base.json`). Defaults are **off / empty**: opt-in is the user's call — ask
   before changing config. Only filesystem-source files inside the project tree that match `paths` are
   ever sent; `kb annotate` prints `skipped <n> unauthorized file(s)` for the rest.
2. The docs are committed (so the proposed diff is reviewable).

## Procedure

1. **Dump the requests** (no model call, no file touched):
   `kb annotate [paths…] --dump-requests <tmp>/kb-requests.json`
   Each request carries `path`, `body`, `contentHash`, a `prompt` that already embeds the ontology
   whitelist (types, llm-tier predicates, aliases, stop-list) and the answer `schema` (JSON Schema).
   Unchanged files (content hash + ontology version) are skipped, so cost scales with edits.
   Use a private temp dir (`mktemp -d`) for both files and delete it when done — requests hold doc bodies.
2. **Fan out `@fast` subagents**, `annotation.batchSize` requests each, temperature 0. Give each subagent
   the request's `prompt` + `body` verbatim and require JSON only, conforming to the request's `schema`.
   Collect the answers into `<tmp>/kb-candidates.json` as
   `{ "<request path>": { "contentHash": "<that request's contentHash>", "answer": <model JSON> } }`.
   Do not edit, re-rank or "fix" model output — the deterministic validator owns that. A malformed file
   exits 2 before any write; a malformed answer or one whose `contentHash` no longer matches the file's
   body (edited since the dump) is reported per file and left unstaged — re-dump that file.
3. **Stage them**: `kb annotate [paths…] --candidates <tmp>/kb-candidates.json`.
   The validator normalizes aliases, drops unparsable / reserved / stop-listed / tier-invalid /
   low-confidence items, writes **every** survivor `proposed`, and mirrors unknown vocabulary into
   `review-queue.jsonl`. Read the summary line (annotated, unchanged, `skipped <n> unauthorized`,
   staged / approved / blocked counts).
4. **Hand over for review.** Show `git diff` of the touched files and the summary. Tell the user the
   next steps are theirs: `kb annotate approve <paths…>` (or `--term <curie>`), `kb annotate reject …`,
   or a hand edit. Stop here — never approve on their behalf.
5. **After the user approved**, offer the curation loop: `kb ontology review` lists unknown CURIEs with
   blocked / staged counts; on the user's say-so `kb ontology promote <curie>` (targeted re-index of the
   citing files, no model call, no markdown change) or `kb ontology reject <curie>` (stop-list), then
   `kb index`.
6. **Optional OKF**: `kb annotate --okf <paths…>` writes an ABSENT top-level `type` from the single
   approved `primary: true` entity; `kb okf lint` checks OKF v0.1 conformance.

## Guardrails

- Never run approve/reject, `ontology promote|reject`, or `--okf` without the user asking for it.
- Never send a file the tool did not authorize; never widen `annotation.paths` yourself.
- Known vocabulary is **not** approval; a model's confidence is never approval.
- If `kb annotate` prints `no model configured` you forgot `--candidates` (or `--dump-requests`).
