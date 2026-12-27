# __tests__/tsc7-wrapper.test.mjs — index

E1–E6, E8, E9, E11: wrapper runs TS 7 from any cwd, forwards exit code, alias-missing message, no bare `tsc` in scripts/shell/send-types, `require("typescript")` stays 5.x, 5-package emit identical 5.9 vs TS 7, codegen on 5.x API, docs name wrapper, team-app leg of `lint` + `quality:changed` clean, team-app type error fails `lint` (temp tree). See change: migrate-typecheck-to-ts7, upgrade-typescript-7.
