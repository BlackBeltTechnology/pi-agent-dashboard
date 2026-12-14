# Design

## Context

See proposal.md - Why. Today's code paths:

- `ProviderEnvFields` owns the variables state: `advancedText`, which comes from `stored.env` plus the
  pre-listed package variables (`packages/client/src/components/settings/ProviderEnvFields.tsx:311`). It also
  owns parsing with mask/secret handling (`parseAdvanced`, `:319`), the refusal auto-open (`:320-323`) and the
  draft it reports through `onChange(EnvDraft)`. The inline `<details data-testid="env-advanced">` renders only
  when `method.envPassthrough` (`:318`, `:553-562`).
- `ProviderEditDialog` keeps the main pane mounted but hidden under a sub-pane "so its fields keep their state"
  (`ProviderEditDialog.tsx:483`). It renders its own Advanced: the package branch (View as JSON only, `:558-566`)
  and the override branch (Endpoint / Models / Edit as JSON / Add another, `:568-582`). Pane titles and Back come
  from `paneLabel` / `back` (`:447-461`).
- `ProviderEnvFields` is mounted in the Edit dialog in three places: the package subscription variables
  (`:683`), the package key/prompts pane (`:699`) and the built-in env fields (`:712`). The Add dialog mounts it
  at `ProviderAddDialog.tsx:315` and is unchanged (proposal Non-goals).

## Goals / Non-Goals

**Goals:** one Advanced in the Edit dialog. Variables behave exactly as today (parse, mask, refusal, draft, single
Save). No change to how `ProviderEnvFields` behaves in the Add dialog.

**Non-Goals:** lifting the variables state into the dialog. Any server or shared change.

## Decisions

### D1. Portal the variables editor into the dialog's Variables pane (durable)

**Context:** the editor's state, parsing, package pre-listing and refusal handling all live in
`ProviderEnvFields`, but the editor has to appear in a dialog pane that `ProviderEditDialog` owns.

**Choice:** `ProviderEnvFields` gains an optional prop
`variablesHost?: { target: HTMLElement | null; onMeta: (m: VariablesMeta) => void }` with
`VariablesMeta = { active: boolean; count: number; invalid: boolean; refused: boolean }`. When `variablesHost` is
present, the component does not render the inline `<details>`. It renders the same `TextAreaField` (same
label, hint, test ids `env-advanced-input` / `env-advanced-error`) through `createPortal` into `target`, and
reports `onMeta` whenever `active`, the count of non-empty `NAME=value` lines, the parse validity or a variable
refusal changes. `ProviderEditDialog` keeps a Variables pane container `<div data-testid="pane-variables">`
mounted at all times but hidden unless `pane.at === "variables"`, the same way it handles `pane-main`. It passes
that element as `target`, so the portalled editor and its state live as long as the dialog does. The element
reaches the prop through a **callback ref that stores it in state** (`const [varsEl, setVarsEl] =
useState<HTMLElement | null>(null)`; `ref={setVarsEl}`). A plain `useRef` would never re-render, so the target
would stay `null` and the editor would never appear. A test covers the first render.

`onMeta` is edge-triggered: `ProviderEnvFields` keeps the last reported meta in a ref and calls `onMeta` only
when a field differs, so a new `variablesHost` object on every dialog render (or `onMeta` in an effect's deps)
cannot loop. The dialog stores meta with `useState`; pane switching on refusal is event-driven (D3). The three `ProviderEnvFields` mounts live in `AuthMain` (`ProviderEditDialog.tsx:634ff`), so `AuthMain`
gains a `variablesHost` prop that it passes through. On unmount `ProviderEnvFields` reports
`{ active: false, count: 0, invalid: false, refused: false }`, so a branch switch inside a live dialog never leaves a
Variables row that opens an empty pane. Before detection resolves (`found === null`, the existing early return)
the editor is absent, as the inline `<details>` is today.

**Rejected:**
- *Lift the state into the dialog* (controlled `variablesText` + `onVariablesText`). This drags `storedSecrets`,
  the package pre-listing and `parseAdvanced` into the dialog or duplicates them. It is a larger diff, and the Add
  dialog would need a second code path.
- *Mount a second `ProviderEnvFields` in the pane.* Two instances would hold diverging state and report two
  drafts.

### D2. Row, meta and navigation

- `Pane` gains `{ at: "variables" }`. `paneLabel` returns "Variables" and `back` returns to main.
- The Variables row renders only when `meta.active`. It goes between Models and Edit as JSON in the override
  branch, and first (above View as JSON) in the package branch.
- Meta count = the variables the editor would store: entries of the parsed `set` plus kept masked names. For a
  built-in, a blank `NAME=` stores an empty value and counts. For a package, blank lines are skipped
  (`skipEmpty = hasPackage`, `ProviderEnvFields.tsx:319`) and do not count. Method-managed fields (e.g. `AWS_REGION` as a Bedrock field) are not
  editor lines and are not counted: they are shown in the main pane.
- Meta text: `none` / `<N> set`. When `invalid` or `refused` is true the meta reads `check` in the error colour,
  so a hidden error is visible from the main pane. `PaneLink` (`ProviderAdvancedPanes.tsx:20`) gains an optional
  `metaTone?: "error"`.
- A generic package (`pkg.generic`) has no Advanced today. When its env fields are active, the dialog renders an
  Advanced section holding only Variables.

### D3. A refusal or parse error moves the user to the pane

Today a variable refusal auto-opens the inline `<details>`. In the dialog, the save handler that receives a
refusal (`ProviderEditDialog` already holds `refusal`) switches to `pane.at === "variables"` on **every** refusal
response that names a variable (`refusal.name` set) while the editor is active. This is the same condition that
today auto-opens the inline `<details>` (`ProviderEnvFields.tsx:320-323`), and the message renders where it does
today: under the variables field (`parseError`, `:449`). The dialog is driven by the response event, not by a meta
edge, so an identical refusal on a re-save navigates again. A parse error only marks the row
(D2), because the user is still typing and Save is already disabled by the draft.

### D4. Read-only block does not lock Variables

`readOnly` (an unwritable block) still applies to Endpoint, Models and JSON only. Variables are written to
`auth.json` through `PUT /api/provider-auth/api-key`, so the pane stays editable (spec delta
`provider-overrides`). Trade-off (accepted): the `ReadOnlyNotice` at the top of the Advanced rows
(`ProviderEditDialog.tsx:573`) stays where and as it is, so it sits above an editable Variables row. The notice is
a muted line that names the file's state (e.g. comments in `models.json`). The Variables pane itself shows no
read-only state and accepts input, which the D4 test asserts.

### D5. Package path: spike findings (what must NOT change)

Spike over the package code and tests (`PackageProviderSetup.tsx`, `ProviderEnvFields.tsx:463-490`,
`__tests__/PackageProviderSetup.test.tsx`, `tests/e2e/package-provider-kinds.spec.ts`):

- **Needs setup / Add stays untouched.** `PackageProviderSetup` mode `add` renders `ProviderAddDialog`
  (`PackageProviderSetup.tsx:239-243`), so #F7-#F9 (unit) and #F25/#F26 (e2e) keep the inline `env-advanced`. Only
  mode `edit` (`ProviderEditDialog`, `:263`) changes.
- **The editor is active for packages exactly when it is today.** A package entry id normally misses the
  catalogue and gets `DEFAULT_METHOD` (`envPassthrough: true`, `provider-env-catalog.ts:282`), so the Variables row
  shows. If a package id ever matched a catalogue id whose method has `envPassthrough: false`, today's inline
  `<details>` is already absent (`advancedActive`, `ProviderEnvFields.tsx:318`). The Variables row is gated on the
  same `active`, so this is no regression.
- **"Never more than one", not "exactly one".** A sign-in-only package without referenced variables mounts no
  editor and has no Advanced today, and keeps none. A session-reported (generic) package always mounts the editor
  in key mode (`package-provider-rows.ts:55`) and today shows only the inline env Advanced. That Advanced becomes
  the dialog's Advanced holding Variables only, so the setting moves without adding a section.
- **Hidden but mounted keeps the unit tests green.** The portal target is mounted with `hidden`, and RTL
  `getByTestId` ignores visibility. So #F10 and the #F6 review "retained blank assignment" find
  `env-advanced-input` with no change. They are kept unchanged as the regression guard. Trade-off: they drive a hidden textarea, so the
  visible user path (Advanced → Variables → Back → Save) gets its own new test from scenario-design.
- **Advanced stays collapsed by default.** Today the package `<details>` starts open (`advancedOpen =
  hasPackage`, `ProviderEnvFields.tsx:317`). Making the dialog's Advanced start open was rejected: e2e #F29 clicks
  the Advanced `summary` to reach `open-json` (`package-provider-kinds.spec.ts:192`), so an already-open section
  would close. The row meta (`<N> set`) is the discoverability cue.
- **Copy fix.** `providerEnv.package.savedTogether` ("The key and the variables below are saved together.",
  `:467`) is wrong once the variables move to a pane. In `variablesHost` mode it uses a new key
  `providerEnv.package.savedTogetherAdvanced` ("... the variables under Advanced → Variables ..."). The
  `env-key-required` error stays in the main pane next to the disabled Save.
- **Known breakers (retarget, nothing else):** e2e #F27 fills `env-advanced-input` in the Edit dialog
  (`package-provider-kinds.spec.ts:166`). Playwright needs it visible, so it opens Advanced → Variables first.
  Built-in: `ProviderAuthSection.test.tsx:1021-1062` wait for the `env-advanced` details and its `open` state
  after a refusal; they become `pane-variables` and D3 navigation.
- **Out of scope, pre-existing:** after a JSON-pane credential save the main pane's variables text is not
  re-seeded (no remount). The portal does not change this.

## Seams under test

- `ProviderEditDialog` rendered with fixtures (RTL, existing `ProviderAuthSection.test.tsx` /
  `PackageProviderSetup.test.tsx` harness). Catches: one Advanced, row order, Variables meta, pane title/Back,
  the env patch sent on Save, refusal navigation, read-only block vs editable Variables. Misses: real portal
  layering inside a browser dialog.
- `ProviderEnvFields` alone (`ProviderEnvFields.test.tsx`). Catches: the inline `<details>` still renders with no
  `variablesHost` (Add dialog), the portal with it, and `onMeta` values. Misses: dialog navigation.
- Playwright `tests/e2e/provider-advanced-settings.spec.ts` (already opens the Edit dialog's Advanced) and
  `tests/e2e/package-provider-kinds.spec.ts` (package Edit). Catches: the real rendered dialog, a visible
  Variables pane, no second Advanced. Misses: nothing extra at unit level, but it is slow and opt-in.
  (`provider-env-config.spec.ts` covers the Add dialog only.)

## Risks / Trade-offs

- [A portal target that is null on the first render] → the pane container mounts with the dialog. Until its ref
  is set, `ProviderEnvFields` renders nothing for the editor, and its state still initialises.
- [Tests that open `env-advanced` in the Edit dialog break] → retarget them to Advanced → Variables. Add-dialog
  tests keep `env-advanced`.
- [Package variables become one click deeper] → accepted by the user. The row meta shows the count, and a refusal
  navigates to the pane (D3).
