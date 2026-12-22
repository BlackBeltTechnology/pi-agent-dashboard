---
schema: guide
title: Tickets
---
# Tickets

Git-native tickets, one folder per ticket. Write them with `tix`; do not edit derived files by hand.

| Question | Tool |
|---|---|
| Find a ticket, or ask about a ticket's state | `ticket_handling` with the submodule `ticket_search` (a query is required), not `kb_search`. For ticket questions this row wins over any general "kb_search first" rule. |
| How something works | `kb_search` |

## Layout

- `config.yaml`: states, types, priorities, relations, people, modules.
- `.schema/<kind>.json`: this repo's schemas. Edit them freely within the limits `tix validate` checks.
- `<KEY>/ticket.md`: static fields and the description. `status`, `resolution`, `assignee`, `parent`, `updated` and `resolved` are derived.
- `<KEY>/events.jsonl`: the source of truth, one event per line, append-only.
- `<KEY>/relations.md`: derived from the link events.
- `<KEY>/comments.md`: append-only comments.
- `<KEY>/attachments.md` and `<KEY>/attachments/`: attachment table and files.

A folder never moves, also when the ticket is closed.

## Merging

`events.jsonl` merges by union in a local merge. Then run `regenerate` (`tix resolve`): derived files are regenerated, never merged by hand. Two comments appended on two branches conflict in `comments.md`; keep both blocks.

## Do not run DOX over this folder

`dox lint --fix` must not run over `tickets/`: it would append a row for every ticket file to this guide.

## Attachments: recommended Git LFS policy

These are recommendations, not format rules.

- Track the files with `tickets/*/attachments/** filter=lfs diff=lfs merge=lfs -text` in the root `.gitattributes`.
- Keep clones and CI on pointer files with `fetchexclude = tickets/**` in the root `.lfsconfig`.
- Any LFS server works. The git host's own is the default; `lfs.url` in `.lfsconfig` names a separate one. Whoever can read that server can read the attachments.
- Files are never overwritten. Attach a new file instead.
- Scan content for secrets and personal data before staging a file: a pushed LFS object is practically permanent.
- Whoever runs the LFS server owns its quota and cost.
- A separate LFS server holds the only copy of the bytes, so it needs its own backup.
