# neighbours-worker.test.ts — index

Docs neighbours in the worker (E51): recording host, `SqliteFtsStore.prototype.neighbors` stub: `context_get {ref,neighbors}` and `{ref,section,neighbors}` post two `fetch` ops with `neighbors:{node,depth}` on the docs db, `workerOnly`, `owner` = session; stub never called; results equal `kb_neighbors`, which posts nothing to the host. Task 9.9i. See change: context-manager-kernel. Request shape `neighbors: {ref,section?,depth,fsSources,cwd}` (r3 B6).
