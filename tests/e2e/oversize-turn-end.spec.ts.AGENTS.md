# oversize-turn-end.spec.ts

L3 test-plan #F3. `[[faux:plain-text]]` warm-up, then `[[faux:spike-bloat]]` (40 MiB `spike_bloat` tool result, `qa/fixtures/spike-bloat.ext.ts`). Asserts: reply `spike bloat done` renders; earlier turn still rendered; no `No messages yet`; `grep` of harness `$HOME/.pi/dashboard/server.log` finds no `frame rejected` / `Max payload`. See change: bound-bridge-event-payloads.
