# parity.test.ts — index

Docs parity (E25): every query of both golden sets, `kb_search` vs `context_search {scope:"docs"}` json: identical (path, heading) lists and byte-equal text, over a private copy of the cached fixture index (`helpers/fixture-index.ts`), source dir absent so the freshness pass is a no-op. ~170 s warm; the cold index build (~10 min) runs in `beforeAll`. Task 9.1. See change: context-manager-kernel.
