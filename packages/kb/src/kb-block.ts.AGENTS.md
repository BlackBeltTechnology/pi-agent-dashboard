# kb-block.ts — index

Pure total sub-parser for the frontmatter `kb:` block. `parseKbBlock({rhs,lines,firstLine,oversize})`: block maps, block lists, scalars (plain, `"…"` with `\"`/`\\`, `'…'` with `''`). Bounds: depth 4, 500 list items, 65,536 UTF-8 bytes. Typed codes: `inline-value`, `duplicate-kb-key`, `flow-collection`, `tab-indentation`, `depth`, `list-size`, `byte-size`, `duplicate-key`, `syntax`, `schema`; `line` is always a FILE line. Whole-block rejection; never throws. Row-producing (`ROW_PRODUCING_FILES`). See change: add-kb-semantic-annotation-plane.
