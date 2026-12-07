# dox-row.ts — index

Linear-time DOX table-row matcher; leaf module, no imports. Exports `matchRow` (strict, closing pipe required) and `matchRowLoose` (closing pipe optional) → `{path, purpose} | null`; `path` is the raw backtick group. Head regex has no ambiguous repetition; tail parsed with `trim`/`endsWith`. Output identical to the old lazy-`(.*?)` regexes (cubic/quadratic on long whitespace), incl. `\r`/U+2028/U+2029 rejection. See change: fix-codeql-small-findings.
