# lessons-warm-roots.test.ts — index

Warm read vs root changes (review r3 B4): `context_get` neighbours (qualified ref) in one session after the other root's dir is removed returns the survivor's links; a root that appears mid-session is indexed before the next read. See change: context-manager-kernel. R4 B3: delete only global copy → project links on first read.
