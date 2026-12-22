---
name: ticket-cycle
description: 'The git-native ticket format under tickets/: layout, events.jsonl, derived files, schemas, config.yaml, validity rules, attachments. Use when reading or reviewing files under tickets/, when a tickets/ validation diagnostic needs explaining, or when editing tickets/config.yaml or tickets/.schema/. Triggers: "ticket format", "tickets/ folder", "events.jsonl", "derived-mismatch", "rename a ticket state".'
---

# Ticket cycle: the format

`tickets/` lives in the repository root only. The package `@blackbelt-technology/tix-api` holds its schemas, templates and the format core that checks it.

## Layout

| Path | Content |
|---|---|
| `tickets/AGENTS.md` | guide (`schema: guide`) |
| `tickets/config.yaml` | workflow, resolutions, types, priorities, relations, themes, people, modules, search weights |
| `tickets/.frontmatter.yaml` | glob → schema binding |
| `tickets/.schema/<kind>.json` | the repo's own schemas: `guide`, `ticket`, `relations`, `comments`, `attachments`, `event`, `config`, `binding` |
| `tickets/<KEY>/ticket.md` | static fields, description, derived state |
| `tickets/<KEY>/events.jsonl` | the source of truth, append-only |
| `tickets/<KEY>/relations.md` | derived; exists only while a link is active |
| `tickets/<KEY>/comments.md` | append-only comments |
| `tickets/<KEY>/attachments.md`, `attachments/` | attachment table and files |

A folder never moves or disappears once it is on the base branch.

## Rules that are easy to break

- State comes from events. Never edit `status`, `status_category`, `resolution`, `assignee`, `parent`, `updated`, `resolved` or `relations.md` by hand; write an event and regenerate.
- Never rewrite, reorder or delete an event line. A wrong event is corrected by a later one.
- A relation is two `link` events, one in each folder, each with its own direction.
- A `move` starts from the state the ticket is in. Any active state may follow any other.
- Comments are never edited. Append a new one.
- Frontmatter is flat: one line per key, no `null`, dates unquoted `YYYY-MM-DD`, `tags` items double-quoted, a block list when an item holds a comma.
- People are display names. A value with `@` is an error.

## Changing `config.yaml` or a schema

- Schemas have no version. `$id` is `urn:ticket-common:<kind>`, a file names its kind as `schema: <kind>`.
- Rename: keep the entry, change `name`, add the old name to `formerly`. A former name is never used again, and `formerly` never merges two entries.
- Retire: `retired: true`. Delete an entry only when no event names it.
- Renaming a key that has a role (`type`, `priority`, `labels`, …) also needs `key_roles`. Ask the user first.
- Schemas carry no `pattern`, and the core keys stay as they are.
- Rewrite every affected file in the same change. Event lines stay.

## Reading a diagnostic

Each diagnostic has a `rule`. `schemas/rules.json` in the package says when each one fires. `derived-mismatch` means: regenerate. `move-from-stale` means: someone moved the ticket meanwhile; look at its state and write a new move.

## Do not run DOX over `tickets/`

`dox lint --fix` must not run over `tickets/`: it would append a row for every ticket file to the guide.

## Attachments: recommended LFS policy

Recommendation, not a format rule: track `tickets/*/attachments/**` with Git LFS, set `fetchexclude = tickets/**` in `.lfsconfig`, scan files before staging (pushed objects are practically permanent), and back up a separate LFS server (`lfs.url`), because it holds the only copy.
