## Why

The settings redesign (`redesign-settings-ux-and-onboarding`) embeds some plugins' settings inside core pages: Roles on Default model & roles, Skill Atlas on Library, plugin pages in `addon-pages.ts` and the settings search index. To do that, core names the plugins directly (`roles`, `roles-card`, `roles-addon`, `skill-atlas`, `demo`). The plugin-boundary gate (`scripts/check-plugin-boundary.mjs`, change `enforce-plugin-boundary-in-ci`) flags these. They are allowlisted for now in `scripts/plugin-boundary-allowlist.json` with a reason that points here.

## What Changes

- A plugin declares where its settings appear (host page id, position, search entries) in its manifest or client contribution. Core does not name it.
- `DefaultModelPage.tsx`, `LibraryPage.tsx`, `addon-pages.ts` and `settings-index-data.ts` render and index plugin content from those declarations.
- Remove the `roles` / `roles-card` / `roles-addon` / `skill-atlas` / `demo` plugin-literal rows from `scripts/plugin-boundary-allowlist.json`.
- Out of scope: the false-positive rows (`browser` client type, `google` / `google-generative-ai` provider ids, `kb-reindex` folder-action id). They stay allowlisted.

## Capabilities

### Modified Capabilities
- `settings-panel`: plugin settings placement on core pages and in settings search comes from plugin declarations.
- `plugin-core-boundary`: the plugin-literal rows above are removed.

## Impact

- `packages/client/src/components/settings/pages/{DefaultModelPage.tsx,LibraryPage.tsx,addon-pages.ts}`
- `packages/client/src/components/settings/search/settings-index-data.ts`
- roles, skill-atlas and demo plugin client contributions
- `scripts/plugin-boundary-allowlist.json`

## Discipline Skills

- `doubt-driven-review`: the shape of the placement declaration becomes a plugin-facing API.
