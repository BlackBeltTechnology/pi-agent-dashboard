# knip-baseline.json — index

(repo root) Knip dead-code baseline. Zero-debt. Measured 2026-12-15: files 0, exports 0, types 0, duplicates 0, enumMembers 0. Prior committed: files 0, exports 231, types 189, duplicates 12, enumMembers 0.
Batch history (`burn-down-knip-dead-code-debt`), baseline lowered each step:
- batch 1 (phases 1+2+3A: skill-asset ignore, plugin entries, everything outside `packages/client` + `packages/server`): exports 231→123, types 189→117, duplicates 12→0.
- batch 2 (`packages/client`): exports 123→67, types 117→64.
- batch 3 (`packages/server`): exports 67→0, types 64→0.
Earlier cleanup (`close-e2e-tooling-followups`): 5 dead files deleted, 6 config-gap files rooted/ignored, 4 uncertain files kept.
See change: burn-down-knip-dead-code-debt.
Debt ceiling, not target. Read by `scripts/knip-ratchet.mjs`. Ceiling 0 every gated class.
Per-class on purpose: scalar total lets deleted file pay for two new dead exports.
Raising class rejected by `knip-ratchet.mjs --check-baseline-diff <ref>`; lowering always allowed. Missing file = hard error, never implicit adoption of current counts. See change: add-knip-dead-code-oracle.
