# btw.ts — index

Side thread (`/btw`) pure core. `BTW_ENTRY_TYPE="dashboard.btw"` (core-reserved; `isCoreReservedEntryType` = `dashboard.` prefix), payload v1 `BtwRecord` (seed/turn/handoff/cleared), `foldBtwEntries(allEntries)` session-scoped file-order fold (unknown `v` ignored), `applyBtwRecord`, `toBtwThreadView` (drops seed transcript), `turnsSinceLastHandoff`, `computeBtwStaleness`, `BtwStateSnapshot`/`emptyBtwState`, `parseBtwCommand`/`isBtwCommandName`. See change: add-btw-side-thread.
