# ProviderEditDialog.tsx — index

Edit dialog for EVERY provider kind (auth rows, custom endpoint, copy). Panes main · Endpoint · Models → model · JSON · Add another; one block draft, one Save with `revision`; main pane stays mounted (hidden). Exports `ProviderEditDialog`, `EditTarget`, `copyOffered`. Built-in save = block `PUT /api/provider-overrides` then credential, restore on refused key; custom/copy = ONE `PATCH /api/providers/:name`. OAuth flow + credential write are section-owned props. See change: add-provider-advanced-settings.

Package rows (`isPackageRow(target.row)`): no override/catalogue fetch, `AuthMain` shows variables (`packageEnv mode:"variables"` for sign-in/prompts rows, `mode:"key"` for key rows) + Remove key (`package-remove-credential` → `onSignOut`), Advanced holds only "View as JSON" → `PackageProviderJson`; `onPackageChanged` fires after a JSON-pane credential write. See change: package-provider-setup.

Review: session-origin package row with stored credential (`pkg.storedCredential`) keeps Remove key (generic DELETE). See change: package-provider-setup (review)
