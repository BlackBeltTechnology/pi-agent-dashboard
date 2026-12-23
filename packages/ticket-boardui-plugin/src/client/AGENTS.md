# packages/ticket-boardui-plugin/src/client

| File | Purpose |
|------|---------|
| `api.ts` | Four GET calls; `Answer` = status + body or error. See change: add-ticket-boardui. |
| `board-logic.ts` | Pure rules: tones, priority bands, filters, former names, columns, card order. No state or priority names. See change: add-ticket-boardui. |
| `board-store.ts` | `BoardStore`: serial reads, merge of partial reads, retry. `openBoard` shares it with top bar. See change: add-ticket-boardui. |
| `BoardApp.tsx` | Page in `<EmbeddedApp>`: states, live refetch, URL rewrite. See change: add-ticket-boardui. |
| `BoardRoute.tsx` | Route component (lazy). Off notice when pill hidden; Focus mode does not hide it. See change: add-ticket-boardui. |
| `Columns.tsx` | Virtualized columns, cards, `ticketHref`. See change: add-ticket-boardui. |
| `Detail.tsx` | Ticket panel: fields, sections, errors, partial notice. See change: add-ticket-boardui. |
| `detail-sections.ts` | `sectionsOf`: recognises sections of `show`, drops unknown shapes. `locationKind` for safe links. See change: add-ticket-boardui. |
| `FilterBar.tsx` | Text, facets, Show closed, active filters, renamed notice. See change: add-ticket-boardui. |
| `HeaderContext.tsx` | Top bar: branch, uncommitted, newer default branch, live updates off, read errors. 60 s refresh. See change: add-ticket-boardui. |
| `index.tsx` | Client entry: `TicketsFolderEntry`, `isTicketFolder`, lazy `TicketBoardRoute`, `catalog`. See change: add-ticket-boardui. |
| `opened.ts` | Tells folder entry that board was opened, so count appears. See change: add-ticket-boardui. |
| `parts.tsx` | Chips, priority badge, status pill, copy button, `CommandRow`. See change: add-ticket-boardui. |
| `popover.ts` | `usePopover`: Escape and outside press close. See change: add-ticket-boardui. |
