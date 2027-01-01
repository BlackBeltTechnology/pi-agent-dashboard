# DOX — packages/obs-studio-plugin/src/client

| File | Purpose |
|------|---------|
| `obs-cue.ts` | Pure `obsCue(status)` (recording, vcam, attention, blocked, connected, stopped), `leadingCue(instances)`, `CUE` tone + message key. See change: add-app-bar-status-slot (D10). |
| `obs-status-store.ts` | Shared OBS poller: `createObsStatusStore` (list ≤ 1/60 s, `live` 5 s / 15 s not running / 20 s after 3 errors, visible tab only, due times outlive a remount), `act` (control + immediate re-read), observer latch on 403 `insufficient_scope`/`operate_required` cleared on shell reconnect; `useObsStatus`, `isRunning`. Never calls `status`. See change: add-app-bar-status-slot (D6). |
| `ObsAppBarChip.tsx` | `app-bar-status` claim (lazy `module`): chip + `ui:popover` with instance picker, scene select, record / virtual camera, "Open OBS panel"; disabled controls show a reason. Exports `useObsAction`. See change: add-app-bar-status-slot. |
| `ObsAppRoute.tsx` | `/obs/*?` claim body: `<EmbeddedApp>` (standalone `/apps/obs/`) around `ObsPanel`. Lazy. |
| `ObsContextGroup.tsx` | `composer-context-group` claim (lazy `module`): state · scene + record / virtual camera toggles, only with live data; selected instance, else first live. See change: add-app-bar-status-slot. |
| `ObsPanel.tsx` | Instance picker, scenes, vcam/record, preview; Start/Retry via `/api/services/:id/{start,retry}` only when not healthy and not `blocked`; never Stop. |
| `ObsSettingsCard.tsx` | Settings card: state, auth, version, exposure warning, recovery, "Open OBS panel". Wave 2: `SettingsItem` per instance + `SettingsStatusPill` (human state word via `STATE_WORD`, raw state only in `data-status`) + `SettingsFacts` (auth, version); warnings = `SettingsNotice`; `pi-obs …` commands in `<code>` + `SettingsCopyButton` "Copy command" (`{cmd}` placeholder split by `withCode`, no backticks); load failure = error notice + Try again, raw code only in Copy details. See change: retro-ux-plugin-settings-wave-2. |
| `api.ts` | Route types, `api()`, `authState`, `lifecycleAction`. |
| `index.tsx` | Barrel: eager `catalog`; `ObsSettings`/`ObsAppClaim` wrappers with own `Suspense` + `lazy()`. `ObsSettings` Suspense fallback = "Loading…" (was null). See change: retro-ux-plugin-settings-wave-2. |
| `usePreview.ts` | `createPreviewPoller` (≤ 1 fps visible only, 0.2 fps after 3 errors) + `usePreview`. |
| `__tests__/obs-cue.test.ts` | State → cue table + order across instances (#E20). See change: add-app-bar-status-slot. |
| `__tests__/obs-status-store.test.ts` | Poller bounds, visibility, remount, mutation, backoff, 403 kinds, authority gained (#P2–#P4, #F9–#F11, #X8–#X10). See change: add-app-bar-status-slot. |
| `__tests__/ObsAppBarChip.test.tsx` | Chip + popover over stubbed routes (#E21–#E23, #F8). See change: add-app-bar-status-slot. |
| `__tests__/ObsContextGroup.test.tsx` | Chat group: instance choice, visibility (#E24, #E25). See change: add-app-bar-status-slot. |
| `__tests__/ObsSettingsCard.test.tsx` | Settings card: state word pill + `<code>` commands + Copy command, no backtick (#E25); 503 load failure → human error + Try again (#X8). See change: retro-ux-plugin-settings-wave-2. |
| `__tests__/i18n.test.ts` | F4 catalog parity. |
| `__tests__/panel.test.tsx` | Panel states. |
| `__tests__/preview.test.ts` | P1 poller (fake timers). |
| `__tests__/surface-harness.tsx` | `stubObsApi`, `renderSurface` (plugin context + real `Popover`), status builders. See change: add-app-bar-status-slot. |
