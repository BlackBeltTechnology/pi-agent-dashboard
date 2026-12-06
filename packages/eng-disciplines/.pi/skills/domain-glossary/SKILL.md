---
name: domain-glossary
description: Keep the project's domain language and decision records sharp during design conversations. Use on "add this to the glossary", "what do we call this", "we use this word two ways", "record this decision", or when a term conflicts with the docs or code. Maintains one glossary per repo and offers gated decision records.
---

# Domain Glossary

> Adapted from `domain-modeling` in [mattpocock/skills](https://github.com/mattpocock/skills) (MIT). See the package `NOTICE`.

## Overview

Shared vocabulary is cheap to lose and expensive to rebuild. This skill keeps **one glossary per repo** current while a conversation resolves terms, challenges a term that drifts, and offers a decision record when a decision is worth keeping. It writes nothing unasked beyond the glossary entry for a term the user has just resolved.

Formats live in `GLOSSARY-FORMAT.md` (glossary entries) and `DECISION-FORMAT.md` (decision records).

## When to Use

- A term is overloaded, fuzzy, or used two ways in one conversation
- The user coins or settles a name for a concept
- Another skill (`deepen-modules`, `interview-me`) hands over a naming question or a rejected candidate's reason
- A decision was just made and the user may want it kept

**When NOT to use:**

- Implementation notes, class names, file layouts — the glossary holds no implementation detail
- A one-off name used once and never again
- Documenting how code works — that belongs in the code or `docs/`

## Process

### 1. Locate the glossary

Apply in this order:

1. Reuse an existing `GLOSSARY.md` or `docs/GLOSSARY.md`. When both `GLOSSARY.md` and `docs/GLOSSARY.md` exist, prefer `docs/GLOSSARY.md` and warn about the duplicate: there is one glossary per repo, so ask whether to merge them.
2. Otherwise create `docs/GLOSSARY.md` when a `docs/` directory exists.
3. Otherwise create a root `GLOSSARY.md`.

Create the file lazily: only when the first term is resolved, never up front. Multi-context glossary maps are out of scope; a monorepo with several contexts keeps one glossary for now.

### 2. Resolve terms in conversation

When a term the user uses conflicts with how the glossary, the docs or the code use it, name the conflict plainly ("the code calls this X, you called it Y") and ask which meaning holds before proceeding. Do not silently pick one. When a fuzzy term is settled, add or update its entry as described in `GLOSSARY-FORMAT.md` at the moment it is resolved. Keep entries free of implementation detail.

### 3. Follow the project's docs convention when writing

Before writing under `docs/`, read the repository's agent instructions (`AGENTS.md` and `CLAUDE.md`).

- If they mandate delegating `docs/` writes, delegate, and batch every term resolved in a turn into one delegated write at the end of the turn instead of one write per term.
- If they set only a style for `docs/` writes, follow that style, batch the turn's terms into one write at the end of the turn, and write it directly (do not delegate).
- Otherwise write the glossary file directly at the moment the term is resolved.

### 4. Gate decision records

A decision gets full treatment only when it is hard to reverse, surprising without context, and the result of a real trade-off; mark it `(durable)`. Every other decision gets at most one line.

All three criteria are required. A decision that fails any one — for example one that is easy to reverse — is not recorded; give it at most one line and move on. Offer that line and write it into a document only on a yes; it is a note, not a recorded decision.

Never write a record unasked. Offer it ("record this so it isn't re-litigated?") and write it only on a yes.

### 5. Place a gated record

- **Inside an active OpenSpec change** (the one the user named or the conversation is working in): add the record to that change's `design.md`, marked `(durable)`.
- **Several changes in flight and none evident:** ask which change, via `interview-me` or `ask_user`. When the user names none, use `docs/adr/`.
- **No change:** write `docs/adr/NNNN-<slug>.md`, created lazily, with the next free number (rule and skeleton in `DECISION-FORMAT.md`).

## Common Rationalizations

| Rationalization | Reality |
|---|---|
| "Record every decision, just in case" | Records that fail the gate bury the ones that matter. At most one line. |
| "Add the class name so people can find it" | The glossary holds language, not implementation. |
| "Two glossaries are fine, one per folder" | One glossary per repo; two drift. |
| "Write the ADR now, ask later" | Offer first; write only on a yes. |

## Red Flags

- A glossary created before any term was resolved
- An entry that names a class, file or function
- A full decision record for a choice that is easy to reverse
- A record written without the user saying yes

## Verification

- [ ] There is at most one glossary file in the repo, and exactly one once a term has been resolved
- [ ] Every new entry follows `GLOSSARY-FORMAT.md`
- [ ] Every full decision record passed all three criteria and is marked `(durable)`, whether it sits in a change's `design.md` or in `docs/adr/`
- [ ] The user said yes before any record was written
