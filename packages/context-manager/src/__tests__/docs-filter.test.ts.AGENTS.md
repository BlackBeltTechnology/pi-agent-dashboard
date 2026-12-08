# docs-filter.test.ts — index

Page length (E26): 25 lessons under docs source `.pi` outrank ≥12 docs; `context_search {scope:"docs", limit:10}` → 10 hits none under `lessons/`; recording host: worker request `limit:10`, `excludePaths [{root:".pi", pathPrefix:"lessons/"}]`, ranking opts = `kb_search`'s, `workerOnly`. Task 9.2. Source equal to / inside a lessons root → `pathPrefix:""` (whole source excluded; also via symlink alias); `..docs` sibling is not a parent. See change: context-manager-kernel.
