# manifest-validator.ts — index

Hand-rolled manifest validator. Throws `ManifestValidationError` with `pluginId` + `reason`. No Zod dep. Validates optional `requires` shape: `piExtensions`/`binaries`/`services` each must be `string[]` when present. See change: add-plugin-activation-ui. Validates `shell-overlay-route` `presentation` is `"page"`\|`"dialog"` — FATAL on an unknown value (unlike `depth`, which warns and defaults) so a typo cannot silently restore the opted-out behaviour. See change: add-route-backed-overlay-dialogs. Requires a non-empty `customType` + `component` on `custom-entry-renderer` claims and rejects intra-plugin duplicate `(custom-entry-renderer, customType)` pairs beside the `tool-renderer`/`command-route` checks. See change: add-custom-entry-renderer-slot. `validateNavHint`: settings-section `nav` shape-checked, DROPPED with one `console.warn` (id, claim index, field) — never fatal; NFKC+trim, label ≤ 40 / description ≤ 200, rejects Unicode Cc/Cf, finite `order`, blank description dropped alone; `nav` on other slots dropped silently. See change: promote-model-roles-settings. `editor-pane-tab`: requires `component` + `pathPrefix` (`^[a-z][a-z0-9-]{1,31}$`, not `diff\|term\|url\|live`), optional `labelComponent`; duplicate prefix within a plugin rejected; fields carried only for that slot. See change: add-browser-editor-pane-tab. Accepts `presentation:"content"` (check + normalisation copy); `"content"` without `depth` FATAL; fatal message lists `"page"`, `"dialog"`, `"content"`; `path` wildcard only as literal trailing `/*?`, other `*` FATAL. See change: add-plugin-app-host. Validates optional `projectTypes` (≤8 entries, 1–16 markers, pinned grammar, fatal). See change: add-project-scoped-apps.

`tool-renderer` claims: `expandWhileRunning` must be boolean, `resultPending` a string; both rejected on any other slot (naming plugin + slot); copied onto the normalized claim only when set. See change: decouple-plugins-from-core (task 4.5).

Optional string `clientBundle` / `clientStyles` (package-relative prebuilt client entry / stylesheet) are type-checked with `client`/`server`/`bridge` and copied onto the normalized manifest when set; layout (dedicated asset root) is checked at discovery by `server/client-layout.ts`, not here. See change: decouple-plugins-from-core (task 6.1).

Optional `emits`: static array of exact event names the plugin may emit into sessions (distinct from inbound `eventTypes`). Rejected with an error naming `emits`: non-array, non-string/empty/whitespace-bearing entry, entry >128 chars, >64 entries, reserved prefix (`roles:` `role:` `model:` `prompt:` `dashboard:` `ui:`, case-insensitive). Absent/`[]` = emits nothing. Exports `MAX_EMITS_ENTRIES`, `MAX_EMITS_ENTRY_LENGTH`. See change: harden-git-terminal-plugin-boundaries (D16).

Validates `requires.piExtensionVersions` (object name→range; empty name / non-string / invalid semver range → `ManifestValidationError`) via in-house `isValidVersionRange` (`./version-range-syntax.ts`; no `semver` in Vite build). See change: move-subagents-to-plugin.

`expandWhenComplete` (tool-renderer only, string export name) validated, normalised onto claim beside `resultPending`. Emitted by codegen (`vite-plugin/index.ts`). See change: add-agent-control-renderer (D3).

`tool-renderer` claim fields `summary` (string export name), `icon` (string), `displayCategory` (one of read|bash|edit|agent|generic); all rejected off `tool-renderer`, carried onto normalized claim. See change: externalize-flows-and-subagents.

`eventGroups` normalized leniently (`normalizeEventGroups`): non-array → none; entries without string `id`+`pattern` dropped; never throws. Pattern length/compile enforced at merge, not here. See change: externalize-flows-and-subagents.
- Normalizes `routeTiers` / `mcpDenylist` (own `/api/plugins/<id>/` prefix, warn+skip), `cardSections` (valid non-core id, known slot), `toolCallCategories` (core ids refused); claim `displayCategory` must be core or own-declared. See change: externalize-flows-and-subagents (phase 7).

`normalizeMcpTools`: manifest `mcpTools` own-prefix rows, snake_case name, known method, unique (7.11b). See change: externalize-flows-and-subagents.

`replayEntryTypes` declaring a core-reserved `dashboard.*` type (e.g. `dashboard.btw`) is REJECTED with `ManifestValidationError` (checked on the raw value; other malformed values stay lenient). See change: add-btw-side-thread (D3).

`folder-settings-page` claims: `component` + `label` (≤40) required; `description` (≤200), `icon`, `badgeComponent` optional (non-string rejected; `description`/`badgeComponent` rejected on other slots; `icon` allowed here, tool-renderer only elsewhere). More than one claim per plugin rejected naming the claim. Copied onto the normalized claim. See change: redesign-kb-folder-page-and-stale-resolver.

`searchEntries` normalised by `normalizeSearchEntries` (drop-don't-throw, warns name plugin): <=50 entries, label 1-80, <=10 keywords of 1-40, `configKey` `[A-Za-z0-9_.-]{1,100}`; plugin always loads. See change: settings-hotfix.

`app-bar-status` joins `shell-headless` in the no-gate rule. See change: add-app-bar-status-slot.

`composer-toolbar-action` claim needs non-empty `ariaLabel`. See change: add-dictation-plugin.
