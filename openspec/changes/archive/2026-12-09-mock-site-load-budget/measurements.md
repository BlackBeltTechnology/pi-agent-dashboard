# Measurements — mock-site-load-budget (task 4.12, test-plan #P3)

Run: 2026-12-09, this worktree's mock site (groups 1–3 applied: Prism single-file entry,
open-only imports, archive not watched), warm server, `mock-check <id> --no-thumbs`.
Only one mock is open in the repo; the other ten are decided, so they are closed and no
longer imported.

| Document | Requests | ms | Budget 700 / 3,000 |
|---|---:|---:|---|
| `2026-12-08-ticket-board-preview` (page) | 836 | 1,847 | over (requests) |
| `…/locate/proposed` | 892 | 823 | over (requests) |
| `…/locate-phone/proposed` | 844 | 829 | over (requests) |
| `…/1/proposed` | 891 | 913 | over (requests) |
| `…/2/proposed` | 848 | 1,058 | over (requests) |
| `…/3/proposed` | 843 | 902 | over (requests) |

Baseline in the proposal (before this change): ~1,590 requests per pane document, 4,764 per
two-pane page. Now: 843–892 per document (−44%), every document under 2 s.

Breakdown of `…/1/proposed` (891 requests, main frame only):

| Source | Requests |
|---|---:|
| `packages/client/src/components/**` | 297 |
| `packages/client/src/lib/**` | 166 |
| `packages/client/src/hooks/**` | 35 |
| plugin clients (`packages/*-plugin/src/client/**`) | ~120 |
| prebundled `deps/chunk-*` | 37 |
| mock + kit + site | ~10 |

What's left is the app's own source, served one module per request in dev. The code
in this change can't reduce it further (plugin-registry stubs and per-document entry
modules are non-goals).

Decision (user, 2026-12-09): keep the 700 / 3,000 ms default. The over-budget mock is a
preview another change is landing, not a design decision, so it is allowed to fail `mock-check`.
