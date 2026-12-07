# lessons-warm-serialize.test.ts — index

R8 B3: warm reindex passes hold the build claim from enumeration to the generation record. Two processes: older pass = child frozen (`FREEZE_AT=reindex`) after its walk, newer = this process. Newer session's search → `stale` with the existing hit, no index of the new lesson; older resumes, deletes nothing, releases the claim; next search → `ok` with both lessons. See change: context-manager-kernel (review r8 B3).
