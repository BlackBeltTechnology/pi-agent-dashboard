# schedule-batch-trigger.ts — index

`scheduleBatchTrigger` (`kind: schedule.batch`) TriggerType. `parse` validates `cron` + a non-empty `on.source`; `arm` reuses the `schedule` cron timer (restart catch-up skip). The trigger vends nothing on fire — the engine leases items from `on.source` and fans out one child per handle. See change: automation-work-source-fanout.
