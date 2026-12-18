# providers-file-write-order.test.ts — index

test-plan #B30 (task 2.22, half a): `node:fs` spy — open `.tmp-*` `w` 0600 → fsync tmp → rename → fsync dir; prior 0644 file ends 0600. Half (b) (P6): bridge store `saveRoleConfig` — same order + 0600; corrupt file refused (`CORRUPT_PROVIDERS_WRITE_ERROR`, bytes unchanged, no rename). See change: extract-roles-from-core.
