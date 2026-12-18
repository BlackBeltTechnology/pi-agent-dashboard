# __tests__/auto-namer-role.golden.test.ts — index

Task 1.7 goldens: `createAutoNamer` + bridge `resolveNamingModel` per naming/fast combo (`fixture.naming.configs`) — selection, registry finds, applied name, exact `auto_name_error` stop text. Surface `auto-name`. See change: extract-roles-from-core. Since P4 the selection goes through `naming-model.ts` on pi's real bus with `attachFixtureBusProvider` (golden `selection` = its `{literal,slot,reason}`). See change: extract-roles-from-core (P4).
