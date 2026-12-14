# Proposal

## Why

A plugin manifest's `requires` (`piExtensions`, `binaries`, `services`, `paths`) applies to every OS. A plugin whose tools differ per OS cannot use it. `bag-mode` (change `add-bag-mode-plugin`) needs `pmset` and `/etc/sudoers.d/pi-bag-mode` on macOS but `systemd-inhibit` and `loginctl` on Linux. Declaring the union would put the plugin page in a false "Needs setup" state on every host. Declaring nothing hides the tools from the host's "Needs" chips and Needs-setup card, so `bag-mode` has to probe and show its tools itself. The manifest also has no way to say which OSes a plugin supports, so an unsupported host shows a plugin that silently does nothing.

## What Changes

- **Per-OS requirements.** `requires.platforms?: { darwin?, linux?, win32? }`, each a `PluginRequirements` without `platforms`. The probe merges the base lists with the running OS's entry (union, de-duplicated). Other OSes' entries are never probed or reported.
- **Supported platforms.** Optional manifest `platforms?: ("darwin" | "linux" | "win32")[]`. On a host not listed, the loader does not run the server entry or register claims, and the status reports `unsupportedPlatform: true`. The plugin page shows "Not available on <OS>" instead of the setup card, and the Add-ons list marks the row.
- **Validation.** The validator accepts only the three OS keys and rejects a nested `platforms` and an empty `platforms` array. Each nested entry gets the same checks as today's `requires`.
- **No report shape change.** `PluginRequirementReport` and `missingRequirements` keep their shape; they only contain the running OS's items, so the client's Needs chips and Needs-setup card work unchanged.
- **Adoption.** `bag-mode` declares its per-OS tools here once this lands and drops the duplicates from its own probe. It keeps the plugin-owned probe for items the host cannot express: the `sudo -n -l` rule-source and polkit permission checks, the `macmon` sample check, and the logind runtime check.

## Capabilities

### New Capabilities
_(none)_

### Modified Capabilities
- `dashboard-plugin-loader`: per-OS `requires.platforms`, manifest `platforms`, the loader skip for unsupported OSes, and the status flag.

## Impact

- **Code:** `packages/shared/src/dashboard-plugin/manifest-types.ts` (`PluginRequirements.platforms`, `PluginManifest.platforms`), `packages/dashboard-plugin-runtime/src/manifest-validator.ts` (nested validation), `packages/dashboard-plugin-runtime/src/server/requirement-probes.ts` (`runRequirementProbesFor` merges by `process.platform`, injectable for tests), `packages/dashboard-plugin-runtime/src/server/loader.ts` (unsupported-platform skip + status flag), `packages/client/src/components/settings/PluginSettingsPage.tsx` and the Add-ons list (the "Not available on <OS>" state).
- **Compatibility:** both fields are optional and additive; existing manifests behave exactly as before. Older hosts ignore the unknown keys. A plugin that needs them sets `hostApi` to the minor that ships them.
- **Docs:** `packages/dashboard-plugin-skill/.pi/skills/dashboard-plugin-scaffold/references/` (manifest reference), `docs/` plugin-authoring page.
- **Rollback:** revert; manifests that use the fields fall back to today's behaviour (all OS requirements ignored, plugins load everywhere).

## Discipline Skills

- `doubt-driven-review`: the two manifest fields become a public plugin-author surface.
- `security-hardening`: the probes still only check existence and PATH lookups; the per-OS merge must not add any execution of declared paths.
- `review-code`: before commit.
