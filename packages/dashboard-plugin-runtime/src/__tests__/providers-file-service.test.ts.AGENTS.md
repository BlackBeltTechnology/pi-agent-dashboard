# providers-file-service.test.ts — index

`providersFile.update`: B31 (non-owned key change / new key refused, bytes unchanged; `providers` refused before read; untrusted ctx has no `providersFile`), owned-key write 0600 preserving other keys, corrupt refusal (quarantine, no content in logs), no-op, chain serialization. See change: extract-roles-from-core (tasks 2.7, 2.23).
