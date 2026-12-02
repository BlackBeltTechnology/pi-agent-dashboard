# ProviderEditDialog.tsx — index

Edit dialog for EVERY provider kind (auth rows, custom endpoint, copy). Panes main · Endpoint · Models → model · JSON · Add another; one block draft, one Save with `revision`; main pane stays mounted (hidden). Exports `ProviderEditDialog`, `EditTarget`, `copyOffered`. Built-in save = block `PUT /api/provider-overrides` then credential, restore on refused key; custom/copy = ONE `PATCH /api/providers/:name`. OAuth flow + credential write are section-owned props. See change: add-provider-advanced-settings.
