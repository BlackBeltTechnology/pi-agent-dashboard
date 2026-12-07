# negatives-validate.test.ts — index

Negatives validation (E31) on a real kb store holding a doc with `zephyrquark` and a chunk of the negatives file with `wombatflux`: `validateInDomain` + `termInIndex(…, EVAL_EXCLUDES)` reject the first, keep the second; the exclusion is what keeps it (control: without it the eval chunk matches); an item without a key term is rejected. Task 10.3. See change: context-manager-kernel.
