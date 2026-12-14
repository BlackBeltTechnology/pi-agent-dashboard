# Design

## Context

- `PluginRequirements` (`packages/shared/src/dashboard-plugin/manifest-types.ts`, ~line 320): `piExtensions`, `piExtensionVersions`, `binaries`, `services`, `paths`; `PluginManifest.requires` at ~line 506. No OS field on the manifest (`PluginManifest`, line 461).
- Validation: `packages/dashboard-plugin-runtime/src/manifest-validator.ts:781` (shape, duplicates, empty entries).
- Probing: `runRequirementProbesFor(requires, deps)` (`packages/dashboard-plugin-runtime/src/server/requirement-probes.ts`, ~line 256) → `{ piExtensions, binaries, services, paths }`; flattened by `missingFromReport`. Called from `loader.ts:1026`.
- Client: `PluginSettingsPage.tsx` derives the Needs-setup card from `missingRequirements` and per-category lists (lines 85, 131, 168).
- First consumer: `add-bag-mode-plugin` design D9 (per-OS tool inventory).

## Decisions

### D1 — Merge, do not replace
The effective requirements = base lists ∪ `platforms[process.platform]` lists, de-duplicated by name. A plugin with shared and OS-specific needs declares each once. `piExtensionVersions` merges by key; a key set in both with different ranges is a validation error.

### D2 — `platform` is injected into the probe deps
`RequirementProbeDeps.platform` (default `process.platform`), so tests probe every OS on one CI host.

### D3 — Unsupported platform = not loaded, visible, not "failed"
On a host not listed in `platforms`, the loader skips the server entry and claims, and sets `status.unsupportedPlatform = true`, `loaded = false`, no `error`. The client shows "Not available on macOS / Linux / Windows" and hides the toggle's effect, never the "Failed to load" pill. Requirements are not probed for such a plugin.

**Rejected.** Letting the plugin entry return early (today's `bag-mode` approach): the host then shows the plugin as healthy and enabled on an OS where it does nothing.

## Seams under test

- Validator: valid nested entries; unknown OS key, nested `platforms`, empty `platforms` array, conflicting `piExtensionVersions` rejected.
- `runRequirementProbesFor` with `deps.platform` = darwin / linux / win32: only the matching entry is probed; union and de-dup; base-only manifests unchanged.
- Loader with a fake manifest listing `platforms: ["darwin"]` on linux: no server entry call, no claims, `unsupportedPlatform: true`.
- `PluginSettingsPage` jsdom: unsupported row renders the "Not available" notice, no Needs-setup card.

## Risks / Trade-offs

- [Older hosts ignore `platforms` and load the plugin everywhere] → Plugins keep their own platform guard until `hostApi` pins the new minor.
- [Arch-level needs (arm64 only)] → Out of scope; OS only.
