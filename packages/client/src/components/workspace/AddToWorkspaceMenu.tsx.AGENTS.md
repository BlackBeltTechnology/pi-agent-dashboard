# AddToWorkspaceMenu.tsx — index

Popover menu listing workspaces plus `+ New workspace…` entry + remove-from-workspace (when owned). Surfaced from the add-to-workspace row of the folder actions menu (`renderAddToWorkspaceButton` in SessionList). Prefers the row's left edge (`preferredAnchor: "left"`); trigger is full menu width. See change: align-add-to-workspace-menu-row. NO "Pin to dashboard" entry — a sidebar folder is already visible. Exports `AddToWorkspaceMenu`. Closes on outside click / Escape. See change: redesign-folder-workspace-add-flow.
