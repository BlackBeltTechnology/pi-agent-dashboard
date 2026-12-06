# @blackbelt-technology/pi-dashboard-openspec-pipeline

Portable OpenSpec pipeline for pi: `plan-proposal`, `ship-it`, `ship-change` and
`setup-openspec-pipeline` skills plus one compiled CLI.

```bash
node dist/cli.js <config|deps-gate|review-prompt|stale-dirs|manifest|ledger|exec|trust|isolate|review|detect|spec-collateral> [--help]
```

Runtime dependency: `yaml` only. Skills reference the CLI by the installed
package path; they never use `npx`.
