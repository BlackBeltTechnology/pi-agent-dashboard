# packages/tix-api/schemas

Ships as `./schemas/*`. No file here carries a regex (D-NOPATTERN); shapes are checked in `src/format/shapes.ts`.

| File | Purpose |
|------|---------|
| `attachments.json` | `attachments.md` frontmatter template. See change: add-ticket-common-format. |
| `binding.json` | `.frontmatter.yaml` template schema. See change: add-ticket-common-format. |
| `comments.json` | `comments.md` frontmatter template. See change: add-ticket-common-format. |
| `config.json` | `config.yaml` template schema. No transition graph. See change: add-ticket-common-format. |
| `event.json` | One `events.jsonl` line; closed `oneOf` by op. Fixed: repo copy must be deep-equal. See change: add-ticket-common-format. |
| `guide.json` | `tickets/AGENTS.md` frontmatter template. See change: add-ticket-common-format. |
| `meta.json` | Closed keyword list every repo schema must pass. See change: add-ticket-common-format. |
| `relations.json` | `relations.md` frontmatter template; relation keys via `additionalProperties`. See change: add-ticket-common-format. |
| `rules.json` | Diagnostic catalogue: id, severity, when. Ids equal `RULES` in `src/format/rules.ts`. See change: add-ticket-common-format. |
| `ticket.json` | `ticket.md` frontmatter template. Property order = key order. See change: add-ticket-common-format. |
