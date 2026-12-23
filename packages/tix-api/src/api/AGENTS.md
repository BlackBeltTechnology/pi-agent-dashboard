# packages/tix-api/src/api

Ticket operations, export `./api`. No ambient input: no `process.env` (only `exec.ts`), no cwd, no output, no network (`__tests__/boundary.test.ts`). Every file access + `git` call goes through `Operation`. Limits come from `../format/source.ts`, never repeated here.

| File | Purpose |
|------|---------|
| `attach.ts` | `attach`, `fetch` via Git LFS. Copy + hash outside lock, row under lock, `git add` after lock; staged blob must be a pointer. See change: add-ticket-api. |
| `board.ts` | `board({keys?})`: config + one record per ticket (`list` entry + `relationCount`, `commentCount`), `unreadable` (reason quotes nothing), `missing`. Config unusable → same error as `search`. See change: add-ticket-api-board-reads. |
| `create.ts` | `new`. Key from `keys.ts`, reservation burned on failure; `--status` needs `confirmDone`. See change: add-ticket-api. |
| `edit.ts` | `edit`: role fields, `set`/`unset` of repo keys, parent as link events; `expect` → `stale`. See change: add-ticket-api. |
| `errors.ts` | `TicketError` (`code`, `details`), `usage`, `invalid`, `asIo`. See change: add-ticket-api. |
| `exec.ts` | Only `child_process` importer. `git` argv arrays, no shell; removes `REMOVED_VARIABLES` (`GIT_DIR` …); timeout kill, `taskkill` tree on win32. See change: add-ticket-api. |
| `filters.ts` | 17 filter fields × operators; former names + aliases replaced with warning. Shared by `list` and `search`. See change: add-ticket-api. |
| `folder.ts` | `TicketFolder`: load + refuse damaged, change in memory, render through `regenerate`. `summaryOf`. See change: add-ticket-api. |
| `guards.ts` | Checks of caller input: keys, ids, refs, URLs, text, unknown options → `usage`. See change: add-ticket-api. |
| `identity.ts` | `resolveWriter`: person > login alias > git name alias > raw name with warning; `@` → `no-identity`. See change: add-ticket-api. |
| `index.ts` | Public entry: `openTickets`, `initTickets`, `TicketError`, types. See change: add-ticket-api. |
| `init.ts` | `initTickets`: scaffold, never overwrite under `tickets/`; `.gitignore`, `.gitattributes`, `.lfsconfig`; LFS URL check. See change: add-ticket-api. |
| `keys.ts` | Base ref → commit; next key = max(base, tree, reservations) + 1. Never fetches. See change: add-ticket-api. |
| `links.ts` | `link`, `unlink`: pr, commit, change (submodules, archive relink), relation both sides. See change: add-ticket-api. |
| `lock.ts` | `Lock`: `wx` file, 30 s heartbeat, stale rules (dead pid, 2 min foreign/worker, 10 min alive), break by rename + put back a newer one. `retryBusy` = win32. See change: add-ticket-api. |
| `merge-state.ts` | Which merge/rebase runs, supported flows only; `mergeConflict` details shape. See change: add-ticket-api. |
| `normalize.ts` | Former names of keys/values in current files; `blockedKeys` = unconfirmed role renames. See change: add-ticket-api. |
| `note.ts` | `note`: themes matched + given, headings demoted. See change: add-ticket-api. |
| `open.ts` | `openRoot` (superproject from submodule, tree mode), handle = one `Operation` per call. See change: add-ticket-api. |
| `operation.ts` | `Operation`: signal until first write, `git` with limit only under lock, symlink-refusing reads; `readFolderAsync` = same checks, async read; `waitToReread`. Checked paths forgotten after every wait. See change: add-ticket-api, add-ticket-api-board-reads. |
| `preview.ts` | `preview(key)`: description ≤ 16,000, latest 20 comments ≤ 4,000 each, cut at line break, fence closed; `partial`. Never reads events or config. See change: add-ticket-api-board-reads. |
| `read.ts` | `list`, `show`, `revisionOf`. `readStates`: for `list`, `next`, `board`: ≤ `PARALLEL_READS` (32) tickets at once, results + error as one by one, key order; damaged file re-read once after 50 ms; `problem` may quote file, `reason` never. See change: add-ticket-api, add-ticket-api-board-reads. |
| `registry.ts` | `<git-common-dir>/tix/`: `keys`, `claims` (JSON lines) under `keys.lock`. None in tree mode. See change: add-ticket-api. |
| `render.ts` | Ids, event/comment/row text; closes open code fences; `ticketSource` for `regenerate`; `wholeCharacters` = cut that splits no grapheme. See change: add-ticket-api, add-ticket-api-board-reads. |
| `repair.ts` | `validate --fix-derived` / `--fix`: journal replay, temp cleanup, re-derive, former names, `key_roles` edit that keeps other bytes. See change: add-ticket-api. |
| `repo.ts` | `loadRules`: config + schemas + diagnostics; `usableRules` = refuse unusable config (`search`, `board`); `activeEntry` = writes use active names. See change: add-ticket-api, add-ticket-api-board-reads. |
| `resolve-check.ts` | Core checks of merged tree vs default side → conflicts, warnings, follow-ups. See change: add-ticket-api. |
| `resolve.ts` | `resolve`: sides from blobs, union, reid, renumbering, link repair, static three-way merge. Index never changed. See change: add-ticket-api. |
| `seams.ts` | `FileSystem`, `Clock`, `random`, `exec` as replaceable functions; `nodeFs` uses `O_NOFOLLOW`; `readAsync` for whole-tree reads. See change: add-ticket-api, add-ticket-api-board-reads. |
| `search-index.ts` | SQLite FTS5 index in `<git-dir>/tix/search.db`, else memory; update by file signature; busy retry by timer 2 s; damage → rebuild. See change: add-ticket-api. |
| `search.ts` | `search`: key, title, typed, stemmed, prefix, any-word groups; BM25 × weight; one-line snippets ≤ 200 chars, whole characters. See change: add-ticket-api, add-ticket-api-board-reads. |
| `submodules.ts` | Submodule paths (nested) and openspec change directories. See change: add-ticket-api. |
| `types.ts` | Public types. Only optional additions after first publish. See change: add-ticket-api. |
| `union.ts` | Pure three-way merge of one folder: by id for lists, per key for static fields. See change: add-ticket-api. |
| `validate.ts` | `validate`: lock-free scan, errors confirmed under short lock; comparison base; future events, key collisions, LFS changes. See change: add-ticket-api. |
| `workflow.ts` | `move`, `claim`, `release`, `next`; policy = warnings; no state name in code but `duplicate`. See change: add-ticket-api. |
| `worktree.ts` | Read adapters for checkout, commit and blobs; tracked files; one path per openspec change. See change: add-ticket-api. |
| `write.ts` | Single write path: lock, journal for >1 folder, fencing per folder, append + rename, restore on error. See change: add-ticket-api. |
