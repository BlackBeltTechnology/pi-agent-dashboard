# Test Plan — settings-fixes-r2

Stage: design   Generated: 2026-12-10

Routing: rendered-component scenarios are L1 vitest `.test.tsx` (remap of the L1 glob `packages/*/**/__tests__/*.test.ts`, user decision); L3 only for the real-viewport window check. No performance requirement carries a threshold, so no performance scenarios.

---

## Scenarios


### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | session-card-section-visibility: live preview | state | L1 | automated | `prefs` input with `focus.enabled=true`, global `git` visible; outer context without Focus | render the preview | git part absent from the preview (the passed prefs win) |
| E2 | session-card-section-visibility: live preview (folder Focus-off) | EP | L1 | automated | real prefs with folder `/a` override `git=false` and `focus.enabled=true` | call `previewPrefsForFolder(real, key(/a))` | result maps the override onto both example cwds and has `focus: undefined` |
| E3 | hover outline: every drawn row has a target | EP | L1 | automated | every row on; stub registry claiming session-card-memory, session-card-badge, session-card-action-bar, sidebar-folder-section and one declared section | render the preview | every offered id except `spawn` and `fx-*` has >=1 `[data-card-part=<id>]` |
| E4 | hover outline: part not drawn outlines nothing | EP | L1 | automated | every row on; no `session-card-memory` claim | render the preview | `memory` has no `[data-card-part]` and is exempt from the guard |
| E5 | tabs: deep link, default, folder ignores view | decision-table | L1 | automated | URL `view` ∈ {absent, `focus`, `bogus`} on global page; `focus` on Folder settings | render the page | Normal / Focus / Normal selected; Folder settings shows no tabs |
| E6 | global defaults: stored semantics | decision-table | L1 | automated | rows: plain (no parent), child with legacy parent ON, child with drafted parent OFF | switch ON / OFF | draft values `null`, `null`/`true` (parent off), `false` per the GlobalCardRow rule |
| E7 | drafts: toggle back to stored | state-transition | L1 | automated | stored `tags=true` (explicit) | switch Tags off, then on | draft entry for `tags` removed; tab not dirty |
| E8 | live preview: Normal ignores Focus | state | L1 | automated | Focus on (built-in), global `git` visible | render Normal tab | Normal preview shows the git part |
| E9 | card-visual-effects: unsaved switch changes only the preview | state | L1 | automated | `fx-status-animation` on | switch it off without saving | preview root `data-fx-status=off`; `<html data-fx-status>` unchanged |
| E10 | folder page stays instant-apply | EP | L1 | automated | Folder settings context (no draft provider), URL `?view=focus` | set "Git row" to Hide | `set_card_section_visibility {path}` sent at once; no tabs rendered |
| E11 | draft: canWrite gating kept | EP | L1 | automated | `canWrite=false` | render both tabs | every row switch disabled |
| E12 | tabs: scroll one-shot keeps view | state | L1 | automated | URL `/settings/session-cards?view=focus&scroll=card-row-git` | render (scroll one-shot fires) | URL keeps `view=focus`; Focus tab selected |
| E13 | focus-mode: built-in pre-fill | EP | L1 | automated | no stored profile; global `process` visible | open Focus tab | `git`, `folder-banner`, `pill-*` read Hide; `process` Show + follows-Normal marker; list mode Accordion; no `Not set` control |
| E14 | focus-mode: first edit copies built-in | state-transition | L1 | automated | no stored profile | set `badge-goal` Show; Save; confirm | one `set_focus_profile` = `builtinProfileFor(ids)` + `badge-goal=true`, `folderListMode=accordion`, no `process` key |
| E15 | focus-mode: edit one profile row | state | L1 | automated | stored sparse profile `{sections:{git:false}}` | set `badge-automation` Show; Save | sent profile = stored + `badge-automation=true` only; no `folderListMode` key |
| E16 | focus-mode: toggle back leaves process unset | state-transition | L1 | automated | no stored profile | `process` Hide then Show | tab clean; Save sends nothing |
| E17 | focus-mode: reset with built-in is a no-op | state | L1 | automated | no stored profile | `Reset to default` | tab clean; nothing sent on Save |
| E18 | focus-mode: ordered edits | decision-table | L1 | automated | stored custom profile | (a) Reset then set `tags` Show; (b) Copy from Normal then set `tags` Hide; Save | (a) built-in + `tags=true`; (b) captured profile + `tags=false` |
| E19 | focus-mode: Copy uses Normal draft + saved list mode | state | L1 | automated | unsaved Normal draft `git=false`; saved list mode `classic`; unsaved config list mode `accordion` | view Focus tab; Copy from Normal | follows-Normal git row and preview hide git; captured profile has `git=false`, `folderListMode=classic` |
| E20 | focus-mode: editing never toggles Focus | state | L1 | automated | Focus off | edit Focus rows, Save, edit, Discard | no `set_focus_mode` sent at any point |
| E21 | visibility rows have help tips | EP | L1 | automated | Focus tab rendered | open every row `?` | each row has a help tip |
| E22 | tabs: Focus tab shows Focus state | EP | L1 | automated | Focus off, then on | render Focus tab | status line reflects off / on |
| E23 | focus-mode: notice | state | L1 | automated | Focus on, Normal tab | activate `Turn off Focus`, then `Edit Focus profile` | notice above the rows; `set_focus_mode false` sent; Focus tab selected |
| E24 | focus-mode: notice placement | EP | L1 | automated | Focus on | render Focus tab; render Folder settings page | no notice on Focus tab; folder notice without `Edit Focus profile` |
| E25 | session-card-section-visibility: Effects requirement (note removed) | EP | L1 | automated | global page | render | no `cards-focus-note` inside Advanced |
| E26 | focus-mode: entry points | EP | L1 | automated | Focus off | render; activate the link | only `focus-settings-switch` + enabled link; no ⋮, `focus-customize`, `focus-profile-label`; navigates to `/settings/session-cards?view=focus` |
| E27 | settings-panel: Update on the Updates tab | state-transition | L1 | automated | `rowActionsInMenu` row with update; states idle / queued / busy | render each state | inline `-update` reads Update / Queued (disabled) / spinner (disabled); no queued badge or busy pill |
| E28 | settings-panel / plugin-settings-consistency: inline actions | EP | L1 | automated | `rowActionsInMenu` row with update and `whatsNewKind` | open ⋮ | no Update or What's new item; inline labelled `-whats-new` present |
| E29 | popover: PackageRow has no floor | EP | L1 | automated | row ⋮ with 3 items | open the menu | menu style has `max-height` and no `min-height` |
| E30 | plugin-settings-consistency: no Update in ⋮ | EP | L1 | automated | feature row with two updatable parts | open ⋮; expand Details; activate a part Update | no per-part Update in ⋮; Details Update calls `onUpdatePart(part)` |
| E31 | remote-access-wizard: no Collapse button | state-transition | L1 | automated | "Anyone with the link" expanded | look for `-collapse`; activate header toggle | no `remote-access-card-public-collapse`; card collapses; toggle `aria-expanded=false` |
| E32 | managed pi settings readable | EP | L1 | automated | 12-entry name→path map | format | 12 entry rows |
| E33 | managed: JSON-text keys parsed | EP | L1 | automated | keys `{"source":"npm:@b/pi-flows","scope":"user"}` and `{broken` | format | row 1 `npm:@b/pi-flows (user)`; row 2 raw key |
| E34 | managed: home + truncation over 60 | BVA | L1 | automated | home `/Users/u`; paths of 60 and 61 chars after `~` substitution | format | 60-char path shown whole as `~/…`; 61-char path middle-truncated; both keep full value |
| E35 | managed: missing homeDir fallback | EP | L1 | automated | no `home`; 80-char path | format | full path (no `~`), middle-truncated |
| E36 | managed: mirror summary | decision-table | L1 | automated | map B = swapped pairs of A; map C differs by one entry | format with `all` | B → `{mirrorOf:A, count}`; C listed normally |
| E37 | managed: home source | EP | L1 | automated | server home `/Users/u` | GET `/api/pi-settings` | response has `homeDir: "/Users/u"` |
| E38 | managed: copy raw | state | L1 | automated | JSON pane blocking (fieldset disabled) | activate `Copy raw JSON` | button enabled; clipboard holds the managed keys with full paths |
| E39 | settings-panel: breadcrumb baseline | EP | L1 | automated | Security & access › Secrets | render header | `h1` + nav in one `items-baseline` group; group and nav `gap-1.5` |
| E40 | settings-panel: themed scrollbars | EP | L1 | automated | Settings and Folder settings (incl. agent-instructions page) | render | `settings-scroll` on Settings rail + page, Folder rail + content, inner editor scroller |
| E41 | settings-panel: Folder settings window | EP | L1 | automated | Folder settings route | render overlays | Folder overlay `frame="window"`, no opaque backdrop, same frame as Settings |
| E42 | settings-panel: Folder settings uses the same window | BVA | L3 | automated | viewport 1920×1080 | open Folder settings for a pinned folder | window 1360×900 centred; dashboard visible around it |
| E43 | package-provider-loading: unset marked | EP | L1 | automated | `$ACME_API_KEY` unset | GET `/api/package-providers` | `keySource` `ACME_API_KEY`, `keySourceUnset:["ACME_API_KEY"]` |
| E44 | package-provider-loading: auth methods | decision-table | L1 | automated | (a) oauth "Acme" + `$KEY`; (b) oauth only; (c) session entry; stored API key on (a) | GET list | (a) methods oauth+api_key, `storedCredentialType:"api_key"`; (b) oauth only; (c) no methods |
| E45 | package-provider-loading: literal hidden | EP | L1 | automated | literal key + secret header | GET list | key source "set by the package"; no key or header value in body |
| E46 | model-proxy: precedence + built-in ambient | decision-table | L1 | automated | (a) stored key + env; (b) built-in `openai` with only `OPENAI_API_KEY` | resolve / list | (a) stored key used; (b) throws No credentials and not listed |
| E47 | model-proxy: resolution headers | EP | L1 | automated | package resolve returns `headers:{X-A:1}`, `baseUrl:https://b` | resolve a request | headers merged; request model copy uses `https://b` |
| E48 | native applied | state | L1 | automated | fixture registers native `native-llm` (2 models, oauth) | global load | applied via `registerNativeProvider`; listed with name, baseUrl, 2 models, oauth method |
| E49 | native: late + announced | state-transition | L1 | automated | native registered after factory returned | late registration | applied without another load; `package_providers_changed` names it |
| E50 | native ownership + twin names | decision-table | L1 | automated | native ids `anthropic`, `anthropic-api`; same id native+config in one package; same id in two packages | global load | refused `name_taken` (both); native wins in-package; first holder across packages |
| E51 | native removal rules | state-transition | L1 | automated | native applied | unregister; package removal; failing reload | removed; removed; last good kept |
| E52 | native out of built-in sign-in | EP | L1 | automated | native with oauth applied | read OAuth registry + status rows | absent from both |
| E53 | model-proxy: native resolves own key | EP | L1 | automated | self-resolving native (`hasConfiguredAuth` true) | list models; resolve request | models listed; request carries resolved key |
| E54 | native: one global row | EP | L1 | automated | native applied; session reports same id | GET list | one row, origin `package` |
| E55 | native shape gate | EP | L1 | automated | provider object without `streamSimple` | global load | skipped with `native_invalid` |
| E56 | native identity guard | state | L1 | automated | native applied | reconcile twice (cache drop) | `registerNativeProvider` called once |
| E57 | command rule scoped to config | EP | L1 | automated | native whose model header is `!cmd` | global load | applied; no `command_value` |
| E58 | virtual models stay skipped | EP | L1 | automated | package registers a virtual model | global load | not applied; reported skipped |
| E59 | Flow status: secret kind | state | L1 | automated | login prompts `{type:"secret",message:"Enter API key"}` | read status | `pending:{kind:"secret",message:"Enter API key"}` (X9 flipped) |
| E60 | Flow status: built-in unchanged | state | L1 | automated | built-in Codex flow; select answered `browser` | next manual_code prompt | `pending.message` unchanged ("…in your browser…") |
| E61 | Flow status: instructions + links | EP | L1 | automated | `auth_url` with `instructions`; `info` with links | read status | `authInstructions` and `links` present |
| E62 | package sign-in start | decision-table | L1 | automated | fake runtime auth: (a) legacy OAuth text,text,select; (b) generic API key; (c) native oauth | POST `/api/package-providers/:id/sign-in` | 200 + `flowId` + first pending: select / secret / native first step |
| E63 | stores credentials like /login | state-transition | L1 | automated | flow (a); stored `env` for the id | answer all three via flow input | auth.json holds the returned credential with the stored `env`; bridges notified; `getDeviceId` reached login |
| E64 | other credential type stored | EP | L1 | automated | auth.json holds API key for `acme-llm` | POST `{method:"oauth"}` | 409 naming the stored type; auth.json unchanged |
| E65 | unknown provider or method | decision-table | L1 | automated | ids: built-in `anthropic`, `name_taken`, session, unknown, resolveAuthJsonKey mismatch; methods: `foo`, login-less apiKey | POST sign-in | 400 each; no flow started |
| E66 | answers out of logs; audit line | EP | L1 | automated | any start + completion | capture audit + logs | lines carry event, actor, socket IP, provider, method, outcome; no answer text |
| E67 | route tier + denylist | EP | L1 | automated | new route registered | run manifest completeness | route has a tier row and an exact denylist row |
| E68 | goal: any package via pi public API | state | L1 | automated | fixture: Form A oauth with `type:"secret"` prompt + `apiKey:"$KEY"`; native provider; real selected pi | sign in each method through the route on the real runtime | secret prompt arrives as `secret`; both credentials stored; models listed |
| E69 | provider-auth-ui: method buttons | EP | L1 | automated | global entry with methods oauth "Acme", api_key | open Details | buttons "Sign in with Acme", "API key"; no `package-provider-login-hint` |
| E70 | other type removed first | EP | L1 | automated | `storedCredentialType:"api_key"` with oauth method | open Details | "Sign in with Acme" disabled with remove-first note; action reads Remove key |
| E71 | key source not set | EP | L1 | automated | `keySourceUnset:["ACME_API_KEY"]` | open Details | key source reads `ACME_API_KEY (not set)` |
| E72 | session provider keeps Add key | EP | L1 | automated | session entry `a-llm`, no key | open Details | Add key + `/login a-llm` hint; no method buttons |
| E73 | landing-page-onboarding: Providers-ready detection (dispatch on sign-in completion) | EP | L1 | automated | package sign-in flow for `acme-llm` | flow reports `status: complete` | exactly one `provider-auth-event` dispatched on `window`, with no credential in its detail |
| E74 | setup memory: round-trip | EP | L1 | automated | stored `{dismissed:true, providerSkipped:true, phoneSkipped:true, lastStep:"folder"}`; corrupt JSON | read / write / clear | record round-trips; corrupt → defaults; clear → defaults |
| E75 | Skip setup remembered on this device | state-transition | L1 | automated | setup unfinished; desktop and phone | Skip setup; new visit (remount) | setup hidden; phone `/` stays the list (no `/setup` redirect); fresh storage shows setup |
| E76 | direct link still opens setup | EP | L1 | automated | skip stored | open `/setup`, `/?setup=folder` | setup shown at requested step |
| E77 | in-flow choices remembered | state-transition | L1 | automated | "Skip for now" on provider, reached folder; "Pair later" | remount | opens at folder; provider bar skipped not done; phone step not reopened; done step clears its skip |
| E78 | Run setup again | state-transition | L1 | automated | unfinished + skipped; finished | render rail / phone list; activate | "Run setup again" clears skip and opens `/setup?setup=<next>`; finished → no entry |
| E79 | folder row: effective value + origin | EP | L1 | automated | folder `/a`, global `tags` visible, `git` hidden; `/a` sets `git:true` | render Folder settings › Session cards | every row is one switch (no Global/Show/Hide radios); `tags` on + "Inherited"; `git` on + "Overridden" + "Use global" button |
| E80 | folder row: flip writes override | state-transition | L1 | automated | folder `/a`, no overrides | flip the "Tags" switch off | `set_card_section_visibility {path:"/a", section:"tags", visible:false}` sent at once; no Save bar |
| E81 | folder row: Use global clears | state-transition | L1 | automated | `/a` sets `tags:false` | activate "Use global" on Tags | `set_card_section_visibility {path:"/a", section:"tags", visible:null}` sent; rows without an override show no button |
| E82 | Reset all to global asks first | decision-table | L1 | automated | `/a` with 0 / 2 overrides | activate "Reset all to global"; confirm; cancel | disabled with 0; with 2 a dialog "Reset 2 rows to global?"; Cancel sends nothing; Confirm sends `reset_folder_card_sections {path:"/a"}` |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| F1 | hover outline: setup banner | state-transition | L1 | automated | example folder not set up (init status hasHook=false) | hover the "Setup banner" row | `[data-card-part=folder-banner]` is outlined; leaving clears it |
| F2 | hover outline: plugin pill | state-transition | L1 | automated | stub automation plugin contributing a folder pill | hover the "Automations pill" row | that pill cell `[data-card-part=pill-automation]` is outlined |
| F3 | hover outline: keeps working after a change | state-transition | L1 | automated | "Git status" toggled off, focus left on its switch, prefs snapshot updated | hover the "Tags" row, then move pointer and focus out of the rows | `data-hl` = `tags` (not `git`); afterwards `data-hl` absent |
| F4 | tabs: URL drives the tab | state-transition | L1 | automated | page mounted on Normal | URL changes to `?view=focus`, then back | selected tab follows each URL change |
| F5 | drafts follow the stored state | convergence | L1 | automated | unsaved draft `git=false` | scripted `card_sections_updated` hides `tags` globally | Tags row reads off; Git row keeps the drafted off |
| F6 | settings-panel Save Bar: global Session cards joins | state | L1 | automated | Normal edit "Git row" off | render the panel | Save Bar "1 unsaved change"; `nav-dirty-session-cards` shown |
| F7 | drafts: survive a page switch | state-transition | L1 | automated | unsaved Normal edit | navigate to Server page and back | edit still shown and counted |
| F8 | drafts: Save writes | convergence | L1 | automated | drafts `git=false`, `tags=false` | activate Save; feed confirming snapshot | two `set_card_section_visibility` sent; Save Bar shows Saved; dot clears |
| F9 | drafts: Discard reverts | state | L1 | automated | unsaved Normal edit | activate Discard | rows and preview show stored values; Save Bar hidden |
| F10 | tabs: switching keeps both drafts | state-transition | L1 | automated | unsaved edits on both tabs | switch tabs twice | both edits still shown |
| F11 | drafts: Save writes both; unconfirmed stays | convergence | L1 | automated | unsaved edits on both tabs; server rejects the profile (no snapshot) | Save, then Discard | Save Bar counts 2; Normal saved; error for the Focus source; Discard reverts the Focus edit |
| F12 | managed readable | state | L1 | automated | managed keys incl. `dashboardPluginBridges` (12) and a mirror | render; expand mirror | each key on a `whitespace-nowrap` line; 12 entries below; mirror count expands; `pi-settings-managed-<k>` ids kept |
| M1 | settings-panel: themed scrollbars | visual/subjective | — | manual-only | Settings + Folder settings in two themes | human looks at rail scrollbars | [judgment: thin, themed, no arrow buttons] |
| M2 | risk: Folder settings narrowing | visual/subjective | — | manual-only | Folder settings at 1040 px | human checks agent-instructions split and Add-ons / Library grids | [judgment: content fits, nothing clipped] |
| M3 | settings-panel: breadcrumb baseline | visual/subjective | — | manual-only | Settings header on desktop | human looks at "Settings › Security & access › Secrets" | [judgment: one baseline, even spacing] |
| F13 | Prompt-driven sign-in steps | state-transition | L1 | automated | flow statuses: select, text, secret, device_code, authUrl+instructions, info links | render each | secret is `type=password autocomplete=off`; others as specified; instructions and links shown |
| F14 | provider-auth-ui: completion / cancel | state-transition | L1 | automated | started package flow | complete; separately cancel | completion shows Sign out; cancel returns to the method buttons |

### Error-handling

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | drafts: unconfirmed write stays unsaved | fault-injection (abort) | L1 | automated | unsaved Normal edit; server never confirms | activate Save; advance 5 s | Save Bar error state; edit still drafted |
| X2 | drafts: retry after landed write | fault-injection (delay) | L1 | automated | write landed but its snapshot was missed; live already equals target | activate Retry | commit resolves with no send; Save Bar Saved |
| X3 | guards: chip leaves Settings | state-transition | L1 | automated | unsaved Normal edit; row with "Differs in 1 folder" chip | activate the chip folder link | `unsaved-changes-dialog` shown; still in Settings |
| X4 | model-proxy: env key authenticates | fault-injection (abort) | L1 | automated | applied config `$ACME_API_KEY` set; no auth.json entry | `getApiKeyAndHeaders(acme-llm/*)` | returns the env value; no "No credentials" |
| X5 | Flow status: package scrubbing | fault-injection | L1 | automated | package flow; text answer `srv.local`, secret `sk-test-123`; login echoes both in progress, pending, links, authUrl | read status | display texts show `•••` for both; `sk-test-123` absent from URLs and URL not opened; `srv.local` kept inside authUrl |
| X6 | package sign-in opens only web links | fault-injection | L1 | automated | package flow publishes `file:///etc/passwd` | auth_url event | no browser open; no `authUrl`; status error naming the scheme |
| X7 | cancel ends a package sign-in at once | fault-injection (abort) | L1 | automated | package login ignoring its signal | cancel; later resolve | `error:"Cancelled"` at once; later credential not written |
| X8 | start answers within 15 s | BVA (delay) | L1 | automated | package login first prompt after 14 s / 16 s | start | 14 s: answers with the prompt; 16 s: answers at 15 s with `status:"pending"`, no pending, prompt reported later |
| X9 | stores nothing on abort / removal | fault-injection (abort) | L1 | automated | pending flow | cancel; server abort; package removed; id taken by another package — then login resolves | auth.json unchanged each time; status error |
| X10 | empty key refused | EP | L1 | automated | API-key flow | submit empty key; login returns `{key:""}` | auth.json unchanged; status error |
| X11 | links safe | fault-injection | L1 | automated | links `javascript:alert(1)` and `https://ok`; instructions with `<b>x</b>` | render | javascript link not a live href (SafeLink); https link live; instructions shown as literal text |
| X12 | setup memory: storage unavailable | fault-injection | L1 | automated | `localStorage` getItem/setItem throw | Skip setup; navigate within the visit | setup hidden for the visit; no error surfaces |

---

## Coverage summary

- Requirements covered: every requirement block in the 13 delta specs has at least one row
- Scenarios by class: edge 77 · perf 0 · frontend 17 · error 11
- Scenarios by level: L1 101 · L2 0 · L3 1
- Scenarios by disposition: automated 108 · manual-only 3

## New infra needed

- none (the real-composition seam E68 reuses the loader test harness; `format-managed-value.test.ts` is a new file in an existing L1 directory)
