# Proposal

> Phase 3 of the archived umbrella `openspec/changes/archive/2026-12-06-unify-context-manager` (task 1.3, design D4, D5, D10). Deviations from the umbrella are listed in `design.md`, "Differences from the umbrella".

## Why

Durable memory is effectively write-only today: 461 writes against 66 reads over 504 conversations, because pi-hermes-memory runs in `policy-only` mode and the model rarely searches on its own. The context manager already searches a `lessons` scope (`.pi/lessons/`, `~/.pi/agent/lessons/`), but nothing can write a lesson and nothing delivers one. Until both exist, pi-hermes-memory cannot be removed and existing memories have no format to be imported into.

## What Changes

- **Lesson files.** One markdown file per lesson, with frontmatter for kind, card, triggers, severity, delivery and lifecycle. Accepted project lessons live in `<repo>/.pi/lessons/` and are shared through git (user decision, 2026-12-24); global lessons live in `~/.pi/agent/lessons/`.
- **`lesson` tool.** `add`, `update` and `retire`, one file per call. It finds near-duplicates first, rejects secrets, and measures each trigger against recent sessions before keeping it. A project lesson written this way in the user's own session works at once; global, blocking and pinned ones wait for the user, as does everything written after reading web content.
- **Cue delivery.** When a tool call, an error or a prompt matches a lesson's trigger, its card (at most 200 characters) is delivered next to the cause. Silent by default, budgeted, and once per lesson until the next compaction. A lesson with severity `block` can stop a tool call, once the user has approved it on that machine. A lesson file that is neither committed nor accepted does nothing.
- **Pinned lessons.** A small set of approved standing rules (at most 2 KB) joins the existing pinned prompt section.
- **Automatic learning, staged.** Background review and correction detection are ported from pi-hermes-memory. They write drafts to a private review list outside the repository. A draft reaches the model only after the user accepts it (user decision, 2026-12-24).
- **Review commands.** `/context lessons` lists, shows, accepts, rejects and retires lessons and drafts.
- **Staleness.** A lesson anchored to a file stops firing when that file changes, until the user accepts it again.
- **Local statistics.** Deliveries and repeats per lesson, in a database that is safe to delete.

Everything stays behind the existing context manager flag, which is off by default. While pi-hermes-memory is installed the context manager still refuses to activate, so nothing changes for current users.

Not in this change:

- Importing existing hermes memories and mining past sessions: `context-manager-lesson-miner`.
- Past-session search and `skill_manage`: `context-manager-session-index`.
- The dashboard review page and removal of the old packages: `context-manager-plugin-cutover`.
- Accepting automatic drafts without review.
- Checklist messages at the end of a run, and lesson cards inside compaction summaries.

Mockup: none. This change has no dashboard UI.

## Capabilities

### New Capabilities

- `lesson-files`: the lesson format, locations, the `lesson` tool, duplicate and secret checks, trigger measurement, lifecycle and staleness.
- `cue-delivery`: which events are matched, how cards and blocks are delivered, budgets, pinned lessons and delivery statistics.
- `lesson-distillation`: automatic drafting from a session, the private review list, and the review commands.

### Modified Capabilities

- `context-retrieval-tools`: retired lessons, and project lessons of untrusted projects, are left out of `lessons` results, and a lesson written by the `lesson` tool is searchable at once.
- `context-manager-runtime`: the requirement that the context manager uses no settlement events is corrected. The shipped compaction already uses them, and automatic drafting does too; what must hold is that tools and delivery work without them in subagent children.

## Impact

- **Code:** new `packages/context-manager/src/lessons/` (format, store, matcher, replay, distillers, commands), wired in `kernel.ts` through the existing consumer, tool and subcommand extension points. `injection.ts` passes the user's prompt to its providers. `packages/kb` fetch requests gain an optional list of allowed roots. `scopes.ts` gains the retired and trust filters and an in-process "lesson written" signal. `status.ts` gains a lessons line.
- **Shared code:** the secret scrub in `packages/session-distiller/src/lora/scrub.ts`, written as a stand-in for this change, moves to `packages/shared`; the LoRA exporter imports it from there.
- **Fork:** patterns, thresholds and prompts from pi-hermes-memory (MIT), with headers and a `NOTICE` entry.
- **Data:** new files under `.pi/lessons/`, `~/.pi/agent/lessons/` and `~/.pi/agent/context/`. Hermes stores are neither read nor changed.
- **Cost:** automatic drafting calls a model. It runs only when a review model is configured.
- **Privacy:** accepted project lessons can be published with the repository. The secret scan covers credentials and e-mail addresses, not personal data in general; user review is the main safeguard.
- **Dependencies:** `packages/context-manager` depends on `packages/shared` for the scrub. No third-party dependency is added.
- Docs: none - (user pages; the developer guide `docs/context-manager.md` is updated) the `lesson` tool and `/context lessons` exist only with the context manager flag, which is off by default and not offered in the UI yet. `context-manager-plugin-cutover` adds the user pages.

## Discipline Skills

- `security-hardening`: lesson files arrive through git, reach the model and can ask to block tool calls; drafts are built from session text.
- `performance-optimization`: the matcher runs on every tool call and result, so it has a latency budget.
- `observability-instrumentation`: delivery and repeat statistics, distiller outcomes in `/context status`.
- `doubt-driven-review`: the file format and the `lesson` tool become public surfaces that the importer and every shared repository depend on.
- `review-code`: before commit.
