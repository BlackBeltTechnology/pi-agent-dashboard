# credential-guard.ts — index

Always-on agent credential guard (no switch, not a sandbox): path + text rules over plugin vault files and pi provider secrets; fails closed, never logs command text. → see `credential-guard.ts.AGENTS.md`

`SCANNED_FIELDS` gains `out`, `paths`, `input` (blender-wasm `sculta_eval` out[], `sculta_export` paths[], `render` input; arrays + nesting scanned). See change: add-sculta-modelling.

Path rule tests every target of `resolveToolTargets` (both pi readings) + older literal name. See change: update-pi-core-1-11-adopt-apis.
