# Decision record format

Adapted from `ADR-FORMAT.md` in [mattpocock/skills](https://github.com/mattpocock/skills) (MIT).

## Gate

A record is written only when all three criteria hold: the decision is hard to reverse, surprising without context, and the result of a real trade-off. A decision that fails any one — for example one that is easy to reverse — is not recorded and gets at most one line. Mark a recorded decision `(durable)`.

## Where it goes

- Active OpenSpec change: that change's `design.md`, marked `(durable)`.
- No change: `docs/adr/NNNN-<slug>.md`, created lazily (do not create `docs/adr/` until the first record).

## Numbering

`NNNN` is zero-padded to 4 digits and is the highest existing number plus one. Gaps are not filled.

- `docs/adr/0001-a.md` and `docs/adr/0003-b.md` exist → next is `0004`.
- `docs/adr/` is empty or absent → next is `0001`.

`<slug>` is a short lowercase hyphenated summary (`use-event-log-for-audit`).

## Skeleton

```markdown
# NNNN. <Title>

Status: proposed | accepted | superseded by NNNN

## Context
What forced the decision; what is surprising about it without this context.

## Decision
What we chose, in one or two sentences.

## Consequences
What becomes easier, what becomes harder, what we gave up (the trade-off).
```

Keep each section short. A record that needs more than a page is probably two decisions.
