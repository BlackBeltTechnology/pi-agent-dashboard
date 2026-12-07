# lessons-purge.test.ts — index

Purge barrier (X10): `closeDb(db,{hold:true})` uncapped (> 2 s), queued search settles before ack, search during hold `cancelled` without reaching the worker, dir deleted before `unhold`, later search rebuilds; foreign live claim → refused naming the PID, no `closeDb`. Task 8.4d. See change: context-manager-kernel.
