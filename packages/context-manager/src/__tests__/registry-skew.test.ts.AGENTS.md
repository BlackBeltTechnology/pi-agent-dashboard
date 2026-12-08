# registry-skew.test.ts — index

Version skew (E13): kb-extension imported with `Symbol.for` redirected to `…v0` while the kernel reads `v1`; kb binds into v0, keeps its own `dox_doctrine` and guard, `/context status` shows `docs: unavailable`, `context_search` returns `(docs unavailable)`; matching versions show `docs: available`. Task 6.4. Matching versions: `docs` shows a chunk count or `empty` (full report, 11.2), not `unavailable`. See change: context-manager-kernel.
