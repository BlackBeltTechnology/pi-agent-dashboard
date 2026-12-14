# Tasks

## 1. Types and validation (TDD)

- [ ] 1.1 Write failing validator tests (design "Seams under test"): valid nested entries; unknown OS key; nested `platforms`; empty or duplicate manifest `platforms`; conflicting `piExtensionVersions`. Then add `PluginRequirements.platforms` and `PluginManifest.platforms` in `packages/shared/src/dashboard-plugin/manifest-types.ts` and the checks in `manifest-validator.ts` until they pass.

## 2. Probe merge (TDD)

- [ ] 2.1 Write failing tests for `runRequirementProbesFor` with `deps.platform` = darwin / linux / win32 (only the matching entry probed, union + de-dup, base-only manifests unchanged). Add `RequirementProbeDeps.platform` (default `process.platform`) and the merge until they pass.

## 3. Loader skip (TDD)

- [ ] 3.1 Write failing loader tests: a manifest with `platforms: ["darwin"]` on linux → no server entry call, no claims, no probes, `unsupportedPlatform: true`, `loaded: false`, no error; a manifest without `platforms` loads as before. Implement in `loader.ts` and the status type until they pass.

## 4. Client

- [ ] 4.1 Mock the "Not available on <OS>" plugin page and Add-ons row with the `frontend-mockup-loop-dashboard` skill; accept it with `mock-decide`.
- [ ] 4.2 Write failing jsdom tests for `PluginSettingsPage` and the Add-ons list (unsupported row: notice, no Needs-setup card, no failure pill); implement until they pass.

## 5. Docs and adoption

- [ ] 5.1 Document both fields in the dashboard-plugin-scaffold manifest reference and the plugin-authoring docs page (delegated to DocScribe). Verify the links resolve.
- [ ] 5.2 In `bag-mode`: declare `platforms: ["darwin", "linux"]` and the per-OS `binaries` / `paths` from its D9 inventory, keep the plugin-owned probe only for what the host cannot express (`sudo -n -l` rule source, polkit, `macmon` sample, logind runtime), and set `hostApi` to the new minor. Verify the bag-mode tool tests and a Linux and a macOS probe report.
