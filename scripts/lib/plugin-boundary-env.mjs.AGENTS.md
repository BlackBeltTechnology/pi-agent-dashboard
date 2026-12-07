# plugin-boundary-env.mjs — index

Env → gate args for `scripts/__tests__/plugin-boundary-real-tree.test.mjs`. Exports `gateArgsFromEnv(env, show)`, `gitShow(spec, cwd)`, `ALLOWLIST_REL`. `PLUGIN_BOUNDARY_STRICT=1` → `--strict`; `PLUGIN_BOUNDARY_BASE=<ref>` → `show("<ref>:scripts/plugin-boundary-allowlist.json")` written to a tmp file → `--debt-base <tmp>`; a failed read THROWS naming the ref (fail closed, no args). `show` injected for tests (#E22, #X1). Set by `ci.yml` unit job (PR base, push strict) and `nightly-tests.yml` (strict). See change: enforce-plugin-boundary-in-ci.
