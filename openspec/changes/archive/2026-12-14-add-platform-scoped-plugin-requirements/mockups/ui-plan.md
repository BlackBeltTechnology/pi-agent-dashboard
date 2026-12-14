# UI plan: Not available on <OS>

Mock: `mockups/2026-12-14-unsupported-platform/mock.tsx`. Every colour is a theme token (`packages/client/src/index.css`); nothing new goes into the theme layer. The panes render the shipped `SettingsPanel`; only the fixtures (what the server reports) are mock code.

## Surfaces

| Surface | Host part (real) | State | Tokens / kit |
|---|---|---|---|
| Plugin page header pill | `PluginHealthPill` → `SettingsStatusPill` | unsupported OS: neutral pill "Not available" (precedence: unknown → unsupported → error → off → not loaded → needs setup) | `SettingsStatusPill` neutral |
| Plugin page body | `PluginPageBody` | unsupported OS: one card "Not available on <OS>"; no Needs-setup card, no plugin body, no failure notice | `--border-secondary`, `--bg-secondary`, `--text-primary` (same card recipe as `NeedsSetupCard`) |
| Add-ons row | `AddonFeatureRow` | unsupported OS: info pill "Not available on <OS>" replaces "Needs setup"; the Details panel shows the same words instead of loaded/enabled | `PILL_INFO` (`--severity-info-*`) |
| Add-ons list / rail | Activation list pill, rail dot | neutral "Not available" pill; muted dot (`--text-muted`) labelled "not available" | `SettingsStatusPill` neutral, `--text-muted` |

## States

| Host | Plugin declares | Page shows |
|---|---|---|
| Linux, tool missing | `requires.platforms.linux` | Needs-setup card naming only the Linux items |
| macOS, nothing missing | `requires.platforms.darwin` | the plugin's own settings, unchanged |
| Windows | `platforms: ["darwin","linux"]` | pill "Not available" + card "Not available on Windows"; toggle unchanged |

Settings shows no info-tone notices (`settings-no-info-notices`), so the body is a plain card, not `SettingsNotice tone="info"`. Colour is never the only signal: the words "Not available" carry the state.

## Accessibility

- The card is plain text in the page flow, read in order after the header; no focus trap, no new interactive control.
- The header switch keeps its accessible name ("<name> on") and state.
- The pill is text, not colour alone (`SettingsStatusPill`).

## Phone (375 px)

One column: header with the pill, Details disclosure, then the card. Frame 5 of the mock.
