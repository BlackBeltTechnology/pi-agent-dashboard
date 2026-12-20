# __tests__/model-resolve.golden.test.ts — index

Task 1.4 goldens: `model:resolve` probe on pi's REAL `createEventBus` (sync emit, swallowed async errors) per corpus case; probe recorded right after emit + settled (`@role:<level>` → empty probe today). Surface `model-resolve`. See change: extract-roles-from-core. P3: canonical `@x:<level>` rows (divergence 3) pin the fallback to its develop answer derived from `resolver/*` (their `model-resolve/*` golden now records the provider behaviour). See change: extract-roles-from-core.

P7: no provider here → literal rows `assertGolden`; every `@` row = generic `noAliasProviderError(ref)` (sync + settled). `@` goldens asserted with the fixture provider in `model-resolve-alias.golden.test.ts`. See change: extract-roles-from-core (P7).
