## 1. Preconditions

- [x] 1.1 Confirm `add-ticket-api` is merged on develop, and that `loadRules`, `readStates`, `summaryOf` and `readBytes` still behave as design "Context" says. Verify: differences are recorded in design.md before any code.
- [x] 1.2 Measure a sequential prototype of `board()` on 6,322 generated tickets: cached, and with file contents, directory entries and inodes dropped from the cache (needs root for `drop_caches`; else after a restart). Verify: numbers are in design.md; when the parallel reader cannot be expected to fit the board's 3 s, stop and ask the user.

## 2. Reader

- [x] 2.1 Store the `list` result of the one-by-one reader on a generated tree with damaged and symlinked entries as the reference for B13. Verify: the test passes on the unchanged code.
- [x] 2.2 Asynchronous read in the file system seam and the bounded parallel whole-tree reader; `list` uses it (design D4). Verify: B13, B14, B15.

## 3. Operations

- [x] 3.1 `board({keys?})`: config, records, `unreadable`, `missing` (design D1, D2). Verify: B1–B10.
- [x] 3.2 `preview(key)` (design D3). Verify: B11, B12.
- [x] 3.3 Types in `types.ts`, both methods on the handle, exported from `./api`. Verify: the package builds, and a plain `.mjs` file opens a tree and calls both.
- [x] 3.4 Search excerpt (design D5): add the missing cases to `search.test.ts` and make `snippetOf` in `search.ts` keep whole characters at the cut. Verify: B17.

## 4. Performance and documentation

- [x] 4.1 Performance test and the final numbers in design.md. Verify: B16.
- [x] 4.2 README section for both operations, stating that a server runs them in a worker; `AGENTS.md` rows. Verify: every new file has a row.
