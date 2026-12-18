# providers-file-write-order.test.ts — index

test-plan #B30 (task 2.22, half a): `node:fs` spy — open `.tmp-*` `w` 0600 → fsync tmp → rename → fsync dir; prior 0644 file ends 0600. Half (b) bridge store = `it.todo` until P6 hardening. See change: extract-roles-from-core.
