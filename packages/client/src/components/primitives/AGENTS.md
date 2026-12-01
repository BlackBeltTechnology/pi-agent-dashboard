# DOX — packages/client/src/components/primitives

Files in this directory. One row per source file. See change: fold-oversized-agents-directories.

| File | Purpose |
|------|---------|
| `ActionButton.tsx` | `<ActionButton action options pendingLabel>` thin wrapper over `useAsyncAction.bind`. → see `ActionButton.tsx.AGENTS.md` |
| `CopyButton.tsx` | Clipboard copy button with copied-state check icon. Exports `CopyButton`. Calls `copyText`; resets state after 1500ms. Fails silently on total failure. Routes through `lib/util/clipboard.ts#copyText` (writeText → hidden textarea + `execCommand("copy")` fallback); ✓ only on a `true` result, still silent on total failure. See change: fix-long-session-ux-degradation (§2). Optional `testId` prop (See change: redesign-directory-card). Revert timer held in a ref: cleared on unmount + restarted on re-click, so no 1500ms callback survives the tree (an uncleared one fired post-jsdom-teardown → `ReferenceError: window is not defined` in unrelated suites). `aria-label` = `title`. See change: retro-ux-chat-rendering. |
| `DialogPortal.tsx` | Re-export shim. Forwards to `@blackbelt-technology/pi-dashboard-client-utils/DialogPortal`. Symbol moved in change `complete-flows-plugin-migration` (Layer 0). |
| `ErrorBoundary.tsx` | Generic React error boundary. Exports `ErrorBoundary`. Catches render errors via `getDerivedStateFromError`;… → see `ErrorBoundary.tsx.AGENTS.md` |
| `InlineMessage.tsx` | Shared severity-styled inline surface. Exports `InlineMessage`, `Severity` (`error`/`warning`/`info`/`success`). Colors from `--severity-*` tokens only. → see `InlineMessage.tsx.AGENTS.md` |
| `InlineRenameInput.tsx` | Autofocusing inline text input for rename. Enter → `onConfirm(trim)`, Escape/blur → `onCancel`; `confirmedRef` guards double-fire. Exports `InlineRenameInput`. |
| `LogBlock.tsx` | Shared monospace log/stderr inset panel. Exports `LogBlock`. Labelled header + copy (always FULL text) + collapse/expand or `preview` (last-N lines) mode; bounded `maxHeightClass` scroll; empty/whitespace text → renders nothing. Registered as UI primitive `ui:log-block` (main.tsx) for the flows-plugin code-node log preview. See change: redesign-directory-card. |
| `PathPicker.tsx` | Reusable keyboard-first path picker with typeahead directory list; opt-in file-manager multi-select. → see `PathPicker.tsx.AGENTS.md` |
| `PathPickerDialog.tsx` | Host impl of `ui:path-picker` plugin primitive. `Dialog` + single-select `PathPicker`; verifies confirmed path is a directory via `/api/browse` before `onSelect`. See change: improve-kb-settings-sources-and-search. `mode="file"`/`accept`: verifies by listing parent with `files=1`, commits matched entry path, refuses directory/missing. See change: add-provider-env-config. |
| `PiLogo.tsx` | Inline SVG brand mark (geometric Π). Exports `PiLogo`. Props: `size` (default 24), `className`, `title`. → see `PiLogo.tsx.AGENTS.md` |
| `SearchableSelectDialog.tsx` | Re-export shim. Forwards to `@blackbelt-technology/pi-dashboard-client-utils/SearchableSelectDialog`. Symbol migrated in change `complete-flows-plugin-migration` (Layer 0). |
| `Toast.tsx` | Canonical `ToastVariant = error\|warning\|success\|info\|neutral` (re-exported by `useAsyncAction`,… → see `Toast.tsx.AGENTS.md` |
| `header-icon-button.ts` | Exports `HEADER_ICON_BTN` (28 px `size-7` `rounded-md` icon-button recipe: `--text-secondary`, `--bg-hover` on hover/`aria-expanded`, selected-chip look on `aria-pressed`) + `HEADER_ICON_SIZE` (0.75 → 18 px). Used by `SessionList` Discord/Settings/funnel, `FocusToggle`, `ThemePicker` trigger. Core-only. See change: polish-sidebar-header-controls. |
