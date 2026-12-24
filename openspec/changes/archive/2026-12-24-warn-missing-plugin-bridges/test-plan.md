# Test Plan — warn-missing-plugin-bridges

| id | requirement | level | disposition | input | trigger | expected observable |
|----|-------------|-------|-------------|-------|---------|---------------------|
| E1 | Reported; nothing to report | L1 | automated | present as string/object, file gone, write switched off, malformed settings | `findMissingPluginBridges` | only the truly missing bridge |
| E2 | Restore keeps other settings | L1 | automated | one missing, one customised entry | `restoreMissingPluginBridges` | entry and ownership added, rest unchanged |
| E3 | Restore route | L1 | automated | one missing bridge | health, restore, restore again | listed; restored with backup; second call writes nothing |
| X1 | Unreadable settings | L1 | automated | invalid JSON | health, restore | health answers; restore 500, file unchanged |
| E4 | Doctor row | L1 | automated | one missing bridge | build row before and after restore | warning naming it, then ok |
| F1 | Panel | L1 | automated | only a missing bridge; restore rejects | render, click Restore | Restore shown, no cleanup button, error inline |
| F2 | Tab count and refresh | L1 | automated | one missing bridge | click Restore | count 1, one POST, restart notice, count cleared |
