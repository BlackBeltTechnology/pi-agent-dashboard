# Proposal

## Why

The provider Edit dialog shows two collapsed **Advanced** sections, one above the other, on most API-key
providers. `add-provider-env-config` gave `ProviderEnvFields` its own Advanced (the `NAME=value` variables box).
`add-provider-advanced-settings` (D1) then embedded `ProviderEnvFields` in the dialog's main pane and added a
dialog-level Advanced (Endpoint, Models, Edit as JSON, Add another). The two were never reconciled. Every
uncatalogued API-key provider (OpenAI, Groq, Mistral, ...) hits it through the catalogue's default method, as do
the catalogued methods where pi passes `env`. Non-generic package providers show it too (package Variables plus
an Advanced holding only View as JSON).

## What Changes

- The Edit dialog keeps exactly one **Advanced** section. `ProviderEnvFields` no longer renders its own
  Advanced inside the Edit dialog.
- The dialog's Advanced gains a **Variables** row whenever the chosen method takes variables. It opens a
  **Variables** pane titled `<provider name> - Variables`, with **Back** returning to the main pane, like
  Endpoint and Models. The row's meta counts the variables set (`none`, `N set`).
- The Variables pane keeps today's behaviour unchanged: one `NAME=value` per line, a masked stored secret is
  kept unless edited, a deleted line removes it, and refusals are shown next to the variable. The edits join the
  dialog's single draft and single **Save**.
- Package providers: a non-generic package provider's Advanced holds **Variables** (the pre-listed package
  variables, with the same key-required rules) above **View as JSON**. This covers both the API-key pane and a
  sign-in-only provider whose registration references variables.
- Row order in Advanced: Endpoint, Models, Variables, Edit as JSON, Add another <provider> (package: Variables,
  View as JSON).
- Mockup: mockups/2026-12-14-provider-single-advanced (in this change). Accepted option A.

## Non-goals

- The **Add provider** dialog stays as it is. It has no dialog-level Advanced, so its inline variables box is
  the only Advanced there.
- Variable validation, masking, limits and the server `env` patch protocol do not change.
- Moving Endpoint/Models fields or changing which providers get Endpoint/Models/JSON. (A session-reported package's
  inline env Advanced becomes a dialog Advanced holding Variables only: same setting, same single section.)

## Capabilities

### New Capabilities

- none

### Modified Capabilities

- `provider-env-config`: "Advanced variables" now says where the box lives. In the Edit dialog it is the
  Variables pane of the dialog's Advanced. The Add pane keeps the inline collapsed Advanced.
- `provider-overrides`: "Advanced panes in the provider dialog" gains the **Variables** row and pane, and its row
  order.
- `provider-copies`: "Add another provider" puts the copy row below Variables as well, not below three rows.
- `provider-auth-ui`: "The API-key pane of a package provider collects its variables" puts package variables
  in the Edit dialog behind Advanced → Variables. The Add/setup pane keeps them inline.

## Impact

- Client: `packages/client/src/components/settings/ProviderEditDialog.tsx` (Variables row + pane, draft
  wiring), `ProviderAdvancedPanes.tsx` (`PaneLink` error-toned meta), `ProviderEnvFields.tsx` (a mode that leaves out its inline Advanced and exposes the variables text and
  errors to the host), i18n keys for the row and pane title.
- Tests: Edit-dialog unit tests that wait for `env-advanced` (`ProviderAuthSection.test.tsx:1021-1062`) and e2e
  #F27 (`package-provider-kinds.spec.ts:166`) are retargeted. Add-dialog tests are unchanged.
- No server, shared, or protocol change.
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/settings-models-roles.mdx
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/providers-health.mdx (package variables "Add the
  variable there" / "under the key" now point to Edit → Advanced → Variables)
- Docs: screens (new capture target showing the Edit dialog's Advanced open with the Variables row; the existing
  `settings-provider-edit` frame never opens Advanced)
- `docs/provider-settings.md` (Pane section: the Advanced = `<details>` line).

## Discipline Skills

- `doubt-driven-review`: the planning review of the spec deltas.
- `code-simplification`: lifting the variables draft out of `ProviderEnvFields` must not duplicate its parsing.
  Run a simplify pass if the state hand-off feels heavy.
