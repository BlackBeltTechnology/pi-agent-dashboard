# __tests__/security-overrides-contract.test.ts — index

`pnpm-workspace.yaml` `overrides` contracts. #E1: every key whose own comment names a GHSA id is bounded inside one major (`pkg@>=N <N.x.y`); overrides without a GHSA id skipped; fixture `proxy-addr@<2.0.8` rejected. #E2: `playwright` + `playwright-core` overrides equal root exact `@playwright/test` pin; mismatch names both versions, missing override fails. See change: bump-runtime-security-advisories.
