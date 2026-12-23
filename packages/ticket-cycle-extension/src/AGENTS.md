# DOX — packages/ticket-cycle-extension/src

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `index.ts` | Default export: registers `ticket_handling` + doctrine guideline. `SUBMODULES` registry (args schema, `coerce`, `run`). Flat `parameters`; args shape in description (Anthropic drops top-level union). `execute` checks args, never throws. See change: add-ticket-handling-tool. |
| `scope.ts` | `ticketScope(cwd)` → `{root, mode, rootMode}`. `TIX_ROOT` read per call, relative to session cwd → tree mode; unset or empty → cwd in git mode. See change: add-ticket-handling-tool. |
| `ticket-search.ts` | `ticketSearch(args, cwd, signal)`: one `tickets.search`, hits in API order. `clean` strips ANSI + Cc/Cf/Zl/Zp, cuts title 200 / snippet 300. Notices, warnings, `TicketError` → lines + `details`. Exports `TicketSearchArgs`, `TICKET_SEARCH_DESCRIPTION`, `FILTER_FIELDS`, `FILTER_OPERATORS`, `coerceLimit`, `DATA_FOOTER`. See change: add-ticket-handling-tool. |
| `tool-result.ts` | `ToolResult`, `textResult`, `errorResult`. See change: add-ticket-handling-tool. |
