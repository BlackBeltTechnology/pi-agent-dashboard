# Proposal

## Why

The ticket board reads every ticket through the ticket API, with no exception (decided 2026-12-23, user), so that the board, `tix` and `ticket_search` cannot disagree about a ticket. `add-ticket-api` gives the board `show` for the detail panel, but nothing for its cards: `list` has no relation or comment count, no board config and no way to refresh single tickets. Without this change the board would have to read the files itself, a second set of reading rules.

`add-ticket-api` is almost finished. This is a follow-up that only adds to it; none of its requirements changes. `board` and `preview` are read operations without a `tix` command of their own; "Ticket operations are callable in-process" lists the operations that have one.

## What Changes

In `@blackbelt-technology/tix-api/api` only:

- **New read operation `board({keys?})`**: the board config and one card record per ticket from one consistent read, with the same field values as `list`, plus counts, the unreadable tickets and why, and requested keys that do not exist (D1, D2).
- **New read operation `preview(key)`**: a shortened ticket (description, relations, latest comments) for a ticket whose `show` result is too large, without reading `events.jsonl` (D3).
- **Parallel file reads** for `board` over the whole tree, and for `list`, whose result does not change (D4).

Non-goals: any write; a change to the result of `list`, `show` or `search`, except the split emoji in a search excerpt (D5); watching files, caching or a done window (the board's own work); sync data (`add-ticket-api-two-way-sync`); new `tix` commands.

It also writes down one existing behaviour, and fixes a cut that can split an emoji: the `snippet` of a search hit is a short one-line excerpt around the match (D5). `ticket_search` and `tix search` cut it at 300 characters and rely on the match being inside.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ticket-api` (introduced by `add-ticket-api`, not yet under `openspec/specs/`): adds "Board read", "Board read agrees with list", "Board config", "Board read with an unusable config", "Unreadable tickets", "Board read by keys", "Ticket preview", "Ticket preview limits", "Whole-tree reads run in parallel" and "Search result excerpt".

## Discipline Skills

- `performance-optimization`: the board's budget is a first load under 3 s for 6,322 tickets; the measured one-by-one read leaves almost no margin. Measure before and after.
- `security-hardening`: parallel reads must keep the symlink and size checks of the existing reader; messages carry no file content.
- `doubt-driven-review`: both operations are public API of a published package.

## Shipping

Group **Ticketing**, after `add-ticket-api` and before `add-ticket-boardui` (declared in `dependencies.yaml`). `ticket-handler-cli` and `add-ticket-handling-tool` wait for it too, because they rely on the search excerpt (D5). Own pull request.

## Impact

- `packages/tix-api/src/api/`: `board.ts` and `preview.ts` (new), `read.ts` (shared parallel reader), `seams.ts` (asynchronous read), `types.ts`, `open.ts`; tests; README and `AGENTS.md` rows.
- Consumer: `add-ticket-boardui`.
- Docs: none - the package README documents the library.
