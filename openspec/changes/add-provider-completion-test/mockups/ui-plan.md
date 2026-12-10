# UI plan: add-provider-completion-test

Surface: Settings ▸ Models ▸ Providers ▸ "Connected" (`pages/ProvidersPage.tsx` → `ProviderAuthSection.tsx`
`AuthRow` + `CustomEndpointRow`). Mock: `2026-12-10-provider-completion-test/`.

## Grounding (shipped today)

- Row = settings kit `ItemRow` (icon `mdiKey`, title, one meta line, ONE status pill, actions, ⋮ menu).
- Buttons: kit `BTN` (`Edit`, `Refresh models`).
- Pill: runtime `SettingsStatusPill` (tones success / info / warning / error / neutral; word required, icon
  decorative, `spinning` for progress). Error line: runtime `SettingsActionError` (one sentence + Copy details).
- Today only custom-endpoint rows render `ProviderHealthPill` (design D8 of redesign-providers-settings-page
  scoped it so). Subscription rows show a success "Connected" pill when a token exists. API-key and
  Environment rows show no pill. **This change reverses D8**: every connected row gets the health pill.

## Proposed row anatomy

```
[key] <Provider name>  <health pill>                         [Test] [Edit] [⋮]
      <badge> · <credential meta>
      <last-test line | error line>
```

- Primary action `Test` (kit `BTN`, `mdiPlayCircleOutline` → `mdiLoading` spinning while testing; label
  "Testing…"). Custom rows keep `Refresh models` (spec: it stays on the row) → order Refresh, Test, Edit.
- ⋮ menu gains "Test with another model…" → an inline (not portaled) model picker under the row:
  kit-style `<select>` (`CONTROL`), first option "Automatic (<model> · <why>)", then the provider's
  text models; `Run test` + `Cancel` (both `BTN`: style lock S8 allows one `BTN_PRIMARY` per page and
  "Add provider" holds it).
- Last-test line (12 px, `--text-secondary`): "<model> answered in <t> · <age>"; Environment / ambient
  rows append "· tested from the dashboard server".
- Failure: `SettingsActionError` with one human sentence; raw scrubbed upstream error behind Copy details.

## States → tokens

| Outcome | Pill (tone · word) | Line under the row |
|---|---|---|
| not tested | neutral · "Not tested" | none |
| testing (manual or auto after login / save) | info · spinning `mdiLoading` · "Testing…" | "Asking <model>…" |
| pending (catalogue not ready) | info · spinning · "Waiting for models…" | none |
| ok | success · "Responds" | last-test line |
| rate-limited (429) | warning · "Rate-limited" | warning line (`--severity-warning-fg`) "The provider is busy or your quota is used up. Sessions may see the same." |
| auth rejected (401/403) | error · "Key rejected" | `SettingsActionError` |
| model unavailable (404 / unknown model) | warning · "Model unavailable" | `SettingsActionError` + hint "Pick another model from ⋮" |
| timeout (15 s) | error · "No answer" | `SettingsActionError` |
| not usable (registry reason) | warning · "Not usable" | warning line with the reason in words (e.g. oauth-incompatible → "This sign-in can't be used by the dashboard's model runtime.") |
| failed (other) | error · "Failed" | `SettingsActionError` |

Colour is never the only signal: every pill carries its word (WCAG 1.4.1); the spinner stops under
`prefers-reduced-motion` (runtime pill already does).

## Rules cited

- Nielsen #1 visibility of system status: the result is shown on the row with model + latency + age.
- Nielsen #9 help users recognize/diagnose/recover: failures say what failed in words and where to act
  (⋮ → another model, Edit → key).
- WCAG 2.2 SC 4.1.3 status messages: pill change is announced (`role="status"` wrapper on the pill;
  error line is `role="alert"` via `SettingsActionError`).
- WCAG 2.5.8 target size: buttons are kit `BTN` (min-h 32 px, ≥ 24 px target).

## Decisions (mock review 2026-12-10, accepted as is)

- Custom-endpoint rows keep three buttons (Refresh models · Test · Edit); meta truncation is acceptable.
  Refresh models stays on the row (existing `provider-connection-test` requirement unchanged).
- Phone: Test is icon-only below `sm`, named by `aria-label` + tooltip.

## Breakpoints

Phone (375 px): `ItemRow` wraps the pill under the title (existing `flex-wrap`); actions stay right;
`Test` is icon-only below `sm` (`aria-label` keeps the name, 32 px target) so the meta line keeps its room;
picker select spans the row width.
