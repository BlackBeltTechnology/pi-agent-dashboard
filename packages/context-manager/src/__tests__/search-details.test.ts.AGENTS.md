# search-details.test.ts — index

K11 `context_search` `details`: single docs scope keeps `hits`/`outcomes` + `scopes.docs` `{outcome,hits,floor,latencyMs}` + `latencyMs`; fused: per-scope count/outcome/floor (`abstained`/`passed`/`off`/`n/a`) in request order, `hits` stays the page length; non-ok scope `n/a`, flag kept; empty query adds nothing. Task 11.2. See change: context-manager-kernel. R4 B6: condensed git, default floor → provider count.
