# packages/tix-api/test-support

Fixtures shared with the `tix` command and the board. Not published.

| File | Purpose |
|------|---------|
| `config.ts` | `testConfig`: test-owned `config.yaml`. See change: add-ticket-api. |
| `fakes.ts` | `FakeClock`, `fakeSeams` (real files + git, call log), `realClock`, `fixedIds`. See change: add-ticket-api. |
| `generator.ts` | `jngTree`: seeded tree with JNG sizes (D17); `writeTree`; `jngTexts`. No vitest import. See change: add-ticket-api. |
| `git-shim.ts` | `git` first on `PATH` that sleeps on one call. See change: add-ticket-api. |
| `jng-tickets.jsonl` | 300 tickets of the public JNG Jira; people, addresses, links replaced; scanned for secrets. See change: add-ticket-api. |
| `lfs.ts` | `requireGitLfs` (throws in CI), `pathWithoutLfs`, `LfsServer`. See change: add-ticket-api. |
| `merge.ts` | Two branches + merge/rebase for `resolve` tests. See change: add-ticket-api. |
| `processes.ts` | `runProcess`, `runWorker`: one operation elsewhere, killed or hung on demand. See change: add-ticket-api. |
| `quality.ts` | Query kinds of design A5; `measure`. No vitest import. See change: add-ticket-api. |
| `runner.ts` | Entry of `processes.ts`. See change: add-ticket-api. |
| `world.ts` | `World` = repo + bare origin + private HOME; `fails`, `snapshot`. See change: add-ticket-api. |
