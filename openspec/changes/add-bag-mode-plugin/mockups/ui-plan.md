# UI plan: Bag mode

Mock: `mockups/2026-12-10-bag-mode/mock.tsx`. All colours are theme tokens (`packages/client/src/index.css`); nothing new goes into the theme layer.

## Surfaces

| Surface | Host part (real) | Plugin part (mock code) | Slot |
|---|---|---|---|
| Composer chip | `ComposerDock` Context lane, runtime `ComposerContextGroup` (`ToolbarGroup` info variant) | `BagModeChip`: one borderless chip button, same metrics as the Quota chip (12 px, min-height 24 px) | `composer-context-group` |
| Chip popover | `ui:popover` (host `Popover`: outside click / Esc dismiss) | `BagModePopover`: `SettingsStatusPill`, `SettingsFacts`, `SettingsNotice`, `SettingsCopyButton`, Arm / Disarm button | (inside the chip) |
| Stop toast | `Toast` primitive via `useShellToast()` (`PluginToastHost`) | `BagModeStopToaster`: warning, `noAutoDismiss`, action "Arm again" | `shell-headless` |
| Settings | `SettingsPanel` → `/settings/plugins/bag-mode` (default `addons` placement, host `PageHeader` + "Bag mode on" switch) | `BagModeSettings`: status group + "Required tools" group (design D9: one row per inventory item, mono path, purpose, `SettingsStatusPill` Found / Missing / Not set up, "Check again") + "Safety limits" group of four `NumberField`s; host Save bar via `useSettingsDraftSource` | `settings-section` |

## States → tokens

| State | Chip word | Chip icon | Pill tone | Notes |
|---|---|---|---|---|
| setup required | Setup | `mdiWrenchOutline` | warning | Popover shows the install command + copy button; Arm disabled |
| off (disarmed) | Off | `mdiBagPersonalOutline` | neutral | Arm enabled |
| armed, nothing busy | Armed | `mdiBagPersonalOutline` | info | "Sleep stays on until a session works" |
| keeping awake | Awake · 1:12 | `mdiCoffeeOutline` | success | Facts: temperature / battery / thermal / time left / busy sessions |
| keeping awake, sleep already off outside Bag mode (D11) | Awake (yours) | `mdiCoffeeOutline` | success "Already on" | Lede says Bag mode will not turn sleep back on |
| cooling (heat pause, D12) | Cooling · 2 | `mdiThermometerAlert` | warning "Paused: cooling" | Facts: CPU / GPU vs 90 / 85 °C, paused group count; buttons Resume now + Disarm |
| stopped (safety) | Stopped | `mdiThermometerAlert` (heat) / `mdiBatteryAlertVariantOutline` (battery) / `mdiShieldAlertOutline` (other) | warning | Notice names reason + reading + limit; toast raised once |
| stopped (work done) | Off | `mdiBagPersonalOutline` | neutral | Last stop shown as plain text, no toast |
| run tool missing | Setup | `mdiWrenchOutline` | warning | Popover: error notice listing each missing tool, its purpose and note (e.g. BusyBox `tail`); Arm disabled |
| weak lock (any armed state) | adds "!" suffix | — | warning notice | "The screen will not lock when the lid closes" |

Text colours: chip word `--text-primary` when armed/awake/stopped, `--text-secondary` when off; severity fills only through the kit (`--severity-*-{bg,fg,border}`). Colour is never the only signal: every state has a word and an icon.

## Accessibility

- Chip: `<button aria-haspopup="dialog" aria-expanded>`; accessible name "Bag mode: <state word>[, screen lock warning]".
- Popover: `role="dialog"` labelled by its title; Esc / outside click close and return focus to the chip.
- Arm / Disarm: real `<button>`, ≥ 32 px high; disabled with a visible reason in setup state.
- Number fields: kit `NumberField` (label, unit chip, hint with bounds, `aria-invalid` + error text when out of range).
- Toast: kit `Toast` (`role="status"`), action button reachable by keyboard.

## Phone (375 px)

The Context lane does not wrap at 375 px: groups past the width are clipped (seen with Quota first). So the plugin claims `priority: 500`, below Quota's 600; slot order is priority ascending, so Bag mode renders first and stays visible. The chip keeps its word. The popover is clamped to the viewport by the host primitive. The settings page is one column.
