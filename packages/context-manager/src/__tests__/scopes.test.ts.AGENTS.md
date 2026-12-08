# scopes.test.ts — index

Single appearance (E22): docs scope excludes lessons root in the query, lessons returns `a.md` once, total once; `kb_search` byte-equal flag on/off; tool level: `context_search {scope:[docs,lessons]}` prints `a.md` once, tagged `[lessons]`. Tasks 8.1, 9.10. See change: context-manager-kernel.
