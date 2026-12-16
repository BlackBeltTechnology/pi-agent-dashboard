# Proposal

## Why

The Pi runtime picker is hard to use and loses a user's own pi. It is a 4-row x 2-column grid ("New sessions" / "Import"), a "Keep both in sync" box, its own Apply button, and two raw "Custom" path fields. A spike against the docker harness showed:

- Pasting a package folder is rejected ("path is a directory"), `~` is not expanded, and nothing says which file is needed.
- Each Custom box sets ONE lane. Spawn needs `dist/cli.js`, import needs `dist/index.js`; the API accepts the wrong file for a lane silently.
- A saved custom pin matches no detected row, so the UI highlights "Automatic" even though the pin exists, and the Custom boxes come back empty on reload. It looks like it reset.
- Apply is a second save model next to the Settings page Save bar.

## What Changes

- Replace the grid with ONE list of pi installs: Built-in (default), found on this computer, and installs the user added. Pick one; both lanes follow it.
- A registry of user-added installs (any number), persisted by the server. One "Add a pi" field accepts a package folder, `cli.js`, `index.js` or the `pi` binary; the server derives BOTH entries from it, expands `~`, and rejects non-pi paths with a short reason.
- Selecting a row only changes pending state. The Settings page Save bar commits it; the picker's own Apply button and `window.confirm` go away. Discard resets it.
- A collapsed "Advanced" keeps separate control of the server-imports lane, for users who choose to split. Splitting is explicit, never implied.
- The saved selection always appears as a selected row after reload (a saved custom pin is never shown as "Automatic").
- Rows below the version floor show "Too old (needs 1.8+)" and cannot be selected; a user can still list them.
- Built-in stays the default when nothing is pinned.

Mock: `openspec/changes/pi-runtime-install-registry/mockups/2026-12-15-pi-runtime-simple` (accepted). Mockup: openspec/changes/pi-runtime-install-registry/mockups/2026-12-15-pi-runtime-simple (in this change)

## Capabilities

### New Capabilities
- `pi-install-registry`: user-added pi installs, the single "Add a pi" validation that derives both entries, and persistence of the registry.

### Modified Capabilities
- `pi-runtime-selection`: one-list selection that drives both lanes by default, split lanes only under Advanced, the selection is saved through the page Save bar, a saved pin always shows as a selected row, and path validation accepts a folder or either entry file.

## Impact

- `packages/client/src/components/settings/PiRuntimeSection.tsx`, `pages/PiPage.tsx`, `PiRuntimeStatusRow.tsx`; `lib/api/pi-runtime-api.ts` (list UI, Save-bar wiring, Add flow).
- `packages/server/src/routes/pi-runtime-routes.ts` (registry endpoints, derive-both-entries, folder/`~` handling).
- `packages/shared/src/pi-installs/` (`validate.ts`, `candidates.ts`, `installs.ts`) and the overrides store for the registry file.
- No new dependency. Existing `~/.pi/dashboard/tool-overrides.json` pins keep working and are shown as selected rows.

## Discipline Skills

- `security-hardening`: the route takes a user path that is later executed as pi; validation and the `networkGuard` stay on every new endpoint.
- `observability-instrumentation`: the registry add/remove and selection write get an audit log line like the existing "pi runtime selection applied".
- `doubt-driven-review`: the stored shape of the registry and the Automatic/Built-in default are hard to reverse.
