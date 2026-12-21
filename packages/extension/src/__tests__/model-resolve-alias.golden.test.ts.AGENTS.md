# model-resolve-alias.golden.test.ts — index

Tasks 2.2 + 2.10 (A7): `model:resolve` on the real bus with the recorded fixture `@` provider attached (`attachFixtureBusProvider`): every non-level corpus case `assertGolden` vs the unchanged 1.4 `model-resolve/*`; canonical `@x:<level>` rows assert ref-level precedence (divergence 3, recorded in P3); listener order core→provider vs provider→core identical. See change: extract-roles-from-core.

P3: every corpus row (incl. divergence-3 level rows) `assertGolden` in both provider modes; A7 runs provider-only. See change: extract-roles-from-core.

P7: fallback deleted → provider-only is the only mode (no `PROVIDER_MODES`). See change: extract-roles-from-core (P7).
