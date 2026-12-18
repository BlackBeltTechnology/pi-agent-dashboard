# __tests__/default-model-apply.golden.test.ts — index

Task 1.10 bridge goldens: `applyDefaultModel` over the alias-default matrix — `setModel`/level/log calls at session_start, pending when unregistered, retry. Surface `default-apply`. See change: extract-roles-from-core.

P5: drives `applyDefaultModel` with `events` = pi's real `createEventBus` + `attachFixtureBusProvider(bus, config)` (was `readRoleConfigFromDisk`); goldens unchanged. See change: extract-roles-from-core (task 5.1).
