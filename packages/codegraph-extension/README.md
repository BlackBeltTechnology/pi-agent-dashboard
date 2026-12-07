# @blackbelt-technology/pi-dashboard-codegraph-extension

pi extension for the **code plane**: registers `codegraph_explore` (code-structure, "who calls X", blast radius) over the
local [CodeGraph](https://github.com/colbymchenry/codegraph) CLI via `codegraph-driver`, runs a lazy per-worktree index
(background cold-start `init`, debounced `sync` on source writes, bounded freshness reconcile — no daemon), and degrades to a
clean "use built-in tools" message when the binary or index is absent.

Independent of the kb (docs-plane) packages by design.
