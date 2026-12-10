# settings-shell.spec.ts — index

L3 shell. #AF1 held config → rail/search/breadcrumb/skeleton then fields; #AF2 Esc → launching `/session/<id>` after rail + search pick + flows page; #AF3 dirty Esc → Discard → session, draft gone; #AF4 `/settings/plugins/flows` reload keeps page + `aria-current`; #AF7 `?tab=security` → canonical, no extra history entry; #AF8 last page used / cleared → Providers; #AF41 dialog + `aria-hidden` underlay, click behind does not navigate; #AX1 500 → `settings-load-error` + Retry; #AX2 config never answers → `?scroll=` not consumed, rail usable. See change: redesign-settings-ux-and-onboarding.

N4: port change + Save → `settings-restart-pill` on /settings/chat; Restart now → one POST /api/restart; no `settings-esc-hint`. See change: settings-hotfix.
N3 (settings-hotfix 9.26): `/settings/devices` → `/settings/remote-access`, no hash, Devices section in view, Back does not return. AF8 last page now `remote-access`. See change: settings-hotfix.
