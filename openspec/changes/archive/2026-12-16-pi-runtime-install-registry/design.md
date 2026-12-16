# Design

## Context

See proposal.md for why. Current state:

- The picker (`packages/client/src/components/settings/PiRuntimeSection.tsx`) holds a pending pair (`pendingSpawn`, `pendingModule`) and commits them with its own Apply button and `window.confirm`, through `POST /api/pi/runtime` (`packages/server/src/routes/pi-runtime-routes.ts:107`).
- The saved selection is the `pi` and `pi-coding-agent` entries of `~/.pi/dashboard/tool-overrides.json` (`packages/shared/src/tool-registry/overrides.ts`). `POST /api/pi/runtime` writes both in one `registry.setOverrides` transaction.
- `validatePiOverridePath` (`packages/shared/src/pi-installs/validate.ts`) rejects any directory and accepts any readable file, so a folder paste fails and a wrong-lane entry file passes.
- Candidates come from `enumeratePiCandidates` (`packages/shared/src/pi-installs/candidates.ts`): bare-import, managed, npm-global, repo-root, PATH, plus a read-only `current` row. A pinned custom path matches none of them, so `rowFor()` in the client falls back to the Automatic row.
- Settings has a draft registry: a section calls `useSettingsDraftSource({ id, page, isDirty, commit, reset })` (`packages/dashboard-plugin-runtime/src/settings-draft-context.tsx:149`) and the shell Save bar commits every dirty source (`packages/client/src/components/settings/settings-controller.ts:609`). `PiSettingsPage` already does this on the same page: `useSettingsDraftSource({ id: "pi-settings", page: "pi", … })` (`packages/client/src/components/settings/PiSettingsPage.tsx:672`).

Spike evidence (docker harness): a custom `cli.js`/`index.js` pair saves, survives a server restart and a session spawn, and shows as `current` and `pinned`. The defects are in the picker and validation, not in persistence.

## Goals / Non-Goals

**Goals:**
- One list, one pick, both lanes follow; split lanes only under Advanced.
- Any number of user-added installs, each added with one path.
- The saved pin always renders as a selected row.
- The picker commits through the page Save bar.

**Non-Goals:**
- Changing how a session's pi is spawned or how the version floor is computed.
- Auto-following the user's PATH pi (decided: Built-in stays the default).
- WSL sessions, which resolve pi inside WSL and are not covered by this selection.

## Decisions

- **Registry lives in its own file, `~/.pi/dashboard/pi-installs.json`, not in `tool-overrides.json` (durable).** The overrides file holds ONE path per tool; a registry needs a list with labels and the derived entries. Putting the list there would change a file the Tools section and the `pi-dashboard-resolve-tool.cjs` bootstrap both read. Rejected: storing the list in `preferences.json` (that file is the client's, written whole by the preferences route, so a concurrent write could drop the list). The selection itself stays in `tool-overrides.json`, so every existing reader keeps working and nothing about spawn changes.
- **The server derives both entries from one path (durable).** `POST /api/pi/installs` takes `{ path }`, expands `~`, rejects relative paths, resolves the file or folder to a package directory with `pkgDirForEntry`, then returns `{ spawnEntry, moduleEntry, version }` from `dist/cli.js` and `dist/index.js`. The client never builds an entry path. Rejected: keeping two client-side fields, which is what lets a user put `cli.js` in the import lane.
- **Selecting a row is client state; Save commits.** The picker registers one draft source via `useSettingsDraftSource({ id: "pi-runtime", page: "pi", … })` (`isDirty` when the pending pair differs from the saved pair; `commit` posts `POST /api/pi/runtime`; `reset` clears pending). `saveLabel` stays the default. Add and Remove write at once (they edit the list, not the selection), matching how the kit's entity rows behave.
- **Row identity is the realpath'd package directory.** `rowFor` matches the saved entry's package directory to a row's package directory, so a pinned custom path selects its row even when it is in the registry or only `current`. An unmatched pin is shown as its own "Current" row, never as Built-in.
- **Built-in means no override.** Selecting Built-in deletes both overrides, the same as today's Automatic row.
- **Advanced split is derived, not stored.** It opens expanded when the saved spawn and import package directories differ, using the existing divergence check.
- One-line hints under the field (`pi 1.10.1`, `No pi found there`, `pi 1.6.2 is too old`) replace the banners; copy matches the accepted mock.

## Seams under test

- `POST /api/pi/installs` and `DELETE /api/pi/installs/:id` (new, route): catches folder/`cli.js`/`index.js`/binary/`~`/relative handling and the too-old case; misses the UI.
- `POST /api/pi/runtime` (existing, route): catches that a derived pair is written in one transaction and Built-in clears both; misses the picker state.
- `PiRuntimeSection` rendered with a mocked `/api/pi/*` (existing component seam): catches row selection, Save-bar dirtiness, Discard, split under Advanced and the saved-pin-is-selected rule; misses real file validation.
- Docker harness browser E2E (existing, `tests/e2e/`): catches add, save, reload and new-session end to end; misses OS-specific paths.

## Risks / Trade-offs

- [A registered path is later deleted or moved] → the row shows "Not found" and is not selectable; the saved pin falls back through the strategy chain as today.
- [A user-supplied path is executed as pi] → same trust model as the existing override and the same `networkGuard`; every add, remove and selection write is audit-logged. This does not sandbox the binary.
- [Two browser tabs add to the registry] → the registry file is written atomically (tmp + rename, like `OverridesStore`); the last write wins, and the list is re-read on each GET.
- [Shell Save bar commits the selection but the server restart is still needed for the import lane] → the existing restart offer stays, shown after Save.

## Migration Plan

- No data migration. Existing `pi` / `pi-coding-agent` pins in `tool-overrides.json` stay valid and now render as selected rows (a pin with no registry entry shows as "Current").
- Roll back by reverting the client and server routes; `pi-installs.json` is ignored by older builds and the overrides file is unchanged.
