# Test Plan — merge-provider-env-into-advanced

Stage: design   Generated: 2026-12-14

Routing: rendered-component scenarios are L1 vitest `.test.tsx`, a remap of the L1 glob
`packages/*/**/__tests__/*.test.ts` (same as `package-provider-setup`). Files:
- `packages/client/src/components/settings/__tests__/ProviderEnvFields.test.tsx` (seam: `ProviderEnvFields` alone)
- `packages/client/src/__tests__/ProviderEditDialog.test.tsx` and `ProviderAuthSection.test.tsx` (seam:
  `ProviderEditDialog` with fixtures)
- `packages/client/src/__tests__/PackageProviderSetup.test.tsx` (seam: the package dialog host)

The real rendered dialog is L3 Playwright (`tests/e2e/provider-advanced-settings.spec.ts`,
`tests/e2e/package-provider-kinds.spec.ts`). No requirement carries a latency threshold, so there are no
performance rows.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | provider-env-config "Advanced variables" (Add keeps inline) | decision-table (host prop absent) | L1 | automated | `ProviderEnvFields` for `openai-api`, stored env `OPENAI_ORG_ID=org-platform`, NO `variablesHost` | render | `env-advanced` `<details>` present, collapsed; `env-advanced-input` inside it holds `OPENAI_ORG_ID=org-platform` |
| E2 | provider-env-config "Advanced variables" (Edit host) | decision-table (host prop present) | L1 | automated | same, with `variablesHost={target: div, onMeta}` | render | no `env-advanced` element; `env-advanced-input` is a descendant of `div`; `onMeta` last called with `{active:true,count:1,invalid:false,refused:false}` |
| E3 | design D1 (callback ref, first render) | state-transition (null→element) | L1 | automated | `ProviderEditDialog` for `OpenAI (API Key)` with stored `OPENAI_ORG_ID` | mount, then wait for render | `pane-variables` contains `env-advanced-input` with `OPENAI_ORG_ID=org-platform`; Variables row (`open-variables`) shows meta `1 set` |
| E4 | provider-overrides meta count | decision-table | L1 | automated | (a) built-in stored masked `MY_TOKEN`; (b) built-in editor text `MY_TOKEN=••••\nFOO=`; (c) package K6 `vars` nothing stored (pre-listed `VARS_TEAM=`/`VARS_TIER=`); (d) package K6 with `VARS_TEAM=platform` typed | read `onMeta` / row meta | (a) `1 set` (b) `2 set` (c) `none` (d) `1 set` |
| E5 | design D1 (edge-triggered `onMeta`) | invariant | L1 | automated | host re-renders `ProviderEnvFields` 5× with a new `variablesHost` object each time, text unchanged | re-render | `onMeta` called exactly once (initial); no React "maximum update depth" warning |
| E6 | design D1 (unmount reports inactive) | state-transition | L1 | automated | `ProviderEnvFields` with host, active | unmount it | `onMeta` last called with `{active:false,count:0,invalid:false,refused:false}` |
| E7 | provider-overrides "Variables row and pane" + provider-copies "Copy row follows Variables" | decision-table (row set) | L1 | automated | `OpenAI (API Key)` api-key row, stored `OPENAI_ORG_ID`, block writable | open Edit, open Advanced | exactly one `summary` with text "Advanced" in the dialog; rows in order `open-endpoint`, `open-models`, `open-variables` (`1 set`), `open-json`, `open-copy` ("Add another OpenAI (API Key)") |
| E8 | provider-env-config "Extra variables only where pi applies them" + provider-overrides "Copy row follows the three rows" | decision-table (envPassthrough false) | L1 | automated | Google Vertex AI on the API-key method | open Edit, open Advanced | no `open-variables`; rows `open-endpoint`, `open-models`, `open-json`, `open-copy` ("Add another Google Vertex AI"); one Advanced |
| E9 | provider-overrides (subscription) | decision-table | L1 | automated | Anthropic (Claude Pro/Max) signed in | open Edit | exactly one "Advanced" summary; no `open-variables` |
| E10 | provider-auth-ui "Package Edit dialog has one Advanced" | decision-table | L1 | automated | K6 `vars` set up with an API key, references `$VARS_TEAM` | open Edit (PackageProviderSetup mode edit) | exactly one "Advanced" summary, NOT open by default; rows `open-variables` then `open-json` |
| E11 | provider-auth-ui "Session-reported package holds Variables only" | decision-table | L1 | automated | session-reported package (`origin:"session"`) with a stored key | open Edit, open Advanced | Advanced holds `open-variables` and no other row; one Advanced |
| E12 | provider-auth-ui ("never more than one"; unchanged none) | decision-table | L1 | automated | sign-in-only package signed in with no referenced variables | open Edit | zero "Advanced" summaries (as today) |
| E13 | provider-auth-ui "Saved-together note points at Variables" | equivalence (Edit vs Add) | L1 | automated | K6 `vars` | (a) open Edit; (b) open Needs setup | (a) `env-package-note` says "under Advanced → Variables" and not "below"; (b) the Add pane note still says "below" (#F7 unchanged) |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | provider-overrides "Variables row and pane" | state-transition (main→variables→main) | L1 | automated | `OpenAI (API Key)` with `OPENAI_ORG_ID=org-platform` | open Advanced → `open-variables` → type `\nOPENAI_PROJECT_ID=proj_dashboard` → `pane-back` | dialog title read `OpenAI (API Key) - Variables` while open; after Back `pane-main` visible, row meta `2 set`, `dialog-submit` enabled |
| F2 | provider-overrides "Variables saved with the dialog's Save" | state-convergence | L1 | automated | as F1 after Back | click `dialog-submit` | exactly one `PUT /api/provider-auth/api-key` with `env: { set: { OPENAI_PROJECT_ID: "proj_dashboard" } }`, no `remove`, no `OPENAI_ORG_ID` |
| F3 | provider-env-config "Stored secret is replaceable, not readable" | equivalence (masked kept) | L1 | automated | row env `MY_TOKEN` secret + `FOO=a` | Variables pane: change `FOO=b`, leave `MY_TOKEN=••••`, Back, Save | PUT `env.set` = `{FOO:"b"}`; `MY_TOKEN` absent from body |
| F4 | provider-overrides "Variables stay editable when the block is read-only" | decision-table | L1 | automated | `OpenAI (API Key)`, override GET `writable:false, reason:"provider_overrides.has_comments"` | open Advanced → Variables, type `X=1` | textarea not `readOnly` and holds `X=1`; `open-endpoint` pane textarea is read-only with the muted reason |
| F5 | provider-overrides (real dialog) | state-convergence | L3 | automated | harness: `putKey(openai, "sk-e2e", env {OPENAI_ORG_ID: "org-e2e"})` | `openEdit("openai-api")`, open Advanced, click `open-variables` | `dialog.locator("summary",{hasText:"Advanced"})` count 1; `env-advanced-input` visible with `OPENAI_ORG_ID=org-e2e`; `pane-back` returns to `pane-main` |
| F6 | provider-auth-ui "Variables for a sign-in-only provider" (retarget #F27) | state-convergence | L3 | automated | `kind-oauth-only` signed in, `OAUTH_ORG` unset | Edit → Advanced → `open-variables` → fill `OAUTH_ORG=o` → `pane-back` → `dialog-submit` | row pill shows `\d+ models?` within 15 s; credential `env.OAUTH_ORG` set |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | provider-overrides "Invalid line is flagged on the row" | equivalence (invalid name) | L1 | automated | Variables text `1BAD=x` | type, then `pane-back` | `open-variables` meta reads `check` with error tone; `dialog-submit` disabled; `env-advanced-error` names `1BAD` |
| X2 | provider-overrides "A refused variable opens the Variables pane" (retargets `ProviderAuthSection.test.tsx:1054-1062`) | fault-injection (server refusal) | L1 | automated | PUT api-key answers 400 refusal `{code:"reserved", name:"NODE_OPTIONS"}` | Variables `NODE_OPTIONS=--inspect` → Back → Save | `pane-variables` visible (not `pane-main`); `env-advanced-error` names `NODE_OPTIONS`; row meta `check` |
| X3 | design D3 (event-driven, re-save) | fault-injection (repeat) | L1 | automated | same refusal returned twice | after X2: `pane-back`, then Save again without edits | dialog shows `pane-variables` again after the second response |
| X4 | provider-auth-ui "Variables alone cannot be saved" (Edit path) | decision-table | L1 | automated | K6 `vars` Edit, no key stored | Variables `VARS_TEAM=platform` → Back | `dialog-submit` disabled; `env-key-required` visible in `pane-main` |

### Regression guards (unchanged tests that must stay green)

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| R1 | provider-auth-ui (package Add / Edit unchanged semantics) | regression | L1 | automated | `PackageProviderSetup.test.tsx` #F7-#F10 and #F6 review cases, file unchanged | `npm test` after group 3 wiring | all pass with zero edits to the file |
| R2 | provider-auth-ui (Needs setup + JSON unchanged) | regression | L3 | automated | `package-provider-kinds.spec.ts` #F25, #F26, #F28, #F29 unchanged | run under `PW_E2E_USE_RUNNING=1` | all pass; only #F27 needed the F6 retarget |
| R3 | provider-overrides F02/F10 unchanged | regression | L3 | automated | `provider-advanced-settings.spec.ts` F01, F02, F10, F11 unchanged | run e2e | all pass (`summary` `.last()` still resolves to the single Advanced) |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | mock `2026-12-14-provider-single-advanced` | visual | — | manual-only | built dialog, dark + light | human compares against the accepted mock frames 1-2 | [judgment: layout matches mock] |

---

## Coverage summary

- Requirements covered: 4/4 delta requirements (provider-env-config, provider-overrides, provider-auth-ui,
  provider-copies), plus the design D1/D3 contracts
- Scenarios by class: edge 13 · perf 0 · frontend 6 · error 4 · regression 3 · manual 1
- Scenarios by level: L1 22 · L3 4 · — 1
- Scenarios by disposition: automated 26 · manual-only 1

## New infra needed

- none. The L3 `putKey` helper in `provider-advanced-settings.spec.ts` gains an optional `env` (if it lacks one).
