# @blackbelt-technology/pi-dashboard-ticket-cycle-extension

pi extension with one agent tool, `ticket_handling`, for the tickets that a repository keeps in `tickets/`. It is a thin wrapper over [`@blackbelt-technology/tix-api`](../tix-api/README.md): the API finds the tree, keeps the search index and ranks the tickets.

## Enable it

Add the package to `packages` in `.pi/settings.json` of the project, or in `~/.pi/agent/settings.json`:

```json
{ "packages": ["npm:@blackbelt-technology/pi-dashboard-ticket-cycle-extension"] }
```

The repository needs a `tickets/` tree with a `config.yaml` (`initTickets` of the API creates one). Nothing else has to be set up; the search does not use the project's kb.

## Search tickets

The agent names the submodule `ticket_search` and passes its args:

```json
{ "submodule": "ticket_search", "args": { "query": "login timeout" } }
```

```json
{
  "submodule": "ticket_search",
  "args": {
    "query": "timeout",
    "filters": [
      { "field": "status_category", "op": "in", "value": ["todo", "in-progress"] },
      { "field": "assignee", "op": "exists", "value": false }
    ],
    "limit": 5,
    "format": "json"
  }
}
```

| Arg | Meaning |
|---|---|
| `query` | Words of the ticket, or its key. Required; `tix list` lists tickets without a query. |
| `filters` | Conditions on the ticket's current state; all must hold. |
| `limit` | Default 10, clamped to 1 to 50. |
| `format` | `condensed` (default) or `json`. |

A filter is `{ field, op, value }`:

- Fields: `status`, `status_category`, `type`, `priority`, `assignee`, `reporter`, `components`, `labels`, `referenced_modules`, `rank`, `changes`, `created`, `updated`, `resolved`, `parent`, `has_comments`, `theme`.
- Operators: `eq`, `in` (a list), `exists` (true or false), and `gte` / `lte` for `rank` and the dates. `has_comments` takes only `eq`, `theme` only `eq` and `in`.

Each hit has `key`, `title`, `status`, `status_category`, `assignee`, `rank`, the matching `field` and a `snippet`.

## Which tree is searched

By default the tree of the git repository that holds the session's directory; from inside a submodule, the one of the superproject. The environment variable `TIX_ROOT` selects `<TIX_ROOT>/tickets/` instead, with or without git. A relative value starts at the session's directory. `details.root` and `details.rootMode` of a result name the choice.

## Ticket text is untrusted

Anyone who can write a ticket can write to the agent. The tool removes escape sequences, control and invisible characters from ticket text, cuts long titles and snippets, and marks every result as untrusted data. It cannot stop a model from following an instruction in a ticket.
