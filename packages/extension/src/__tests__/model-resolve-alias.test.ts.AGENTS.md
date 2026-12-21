# model-resolve-alias.test.ts — index

Core alias seam on the real bus: A1 (ref level beats literal, bare `.ref`), A6 (missing literal, 20-model cap = develop), A8 (`probe.model` in the emit tick, auth pending), A10 (presence decides fallback; `lookupRole` spy), B19 (no cache), B20 (diagnostics merge). See change: extract-roles-from-core (tasks 2.8-2.12, 2.20, 2.21).

P3: all cases run in both provider modes; A10 (n,–) asserts the fallback (fallback mode) or the generic error with no `lookupRole` call (provider-only). See change: extract-roles-from-core.

P7: single mode; `lookupRole` spy / `role-manager` mock dropped (module deleted); A10 (n,–) → generic error; A6 pins the develop probe literally. See change: extract-roles-from-core (P7).
