# packages/tix-api/templates

Ships as `./templates/*`; `tix init` copies them.

| File | Purpose |
|------|---------|
| `config.yaml` | → `tickets/config.yaml`. GitHub-status workflow, no transition graph. See change: add-ticket-common-format. |
| `frontmatter-binding.yaml` | → `tickets/.frontmatter.yaml`. See change: add-ticket-common-format. |
| `gitattributes` | Lines for root `.gitattributes`: union merge of `events.jsonl`, LFS. See change: add-ticket-common-format. |
| `lfsconfig` | Lines for root `.lfsconfig`; no `url`. See change: add-ticket-common-format. |
| `tickets-guide.md` | → `tickets/AGENTS.md`. DOX warning, `ticket_search` routing row, LFS recommendation. See change: add-ticket-common-format. |
