# DOX — packages/client/src/components/settings/kit

Files in this directory. One row per source file. See change: redesign-settings-ux-and-onboarding.

| File | Purpose |
|------|---------|
| `Advanced.tsx` | `Advanced` disclosure, collapsed, count label, `aria-expanded`/`aria-controls` (S12). Optional `toggleTestId` names the toggle (Browse URL install: `url-install-toggle`). See change: fix-addons-browse-schema-drift. `<section>` carries `data-block-title={label.trim()}` (test-only marker: block title a row sits in, read by the search-index drift guard). See change: settings-search-coverage. |
| `ConfirmDialog.tsx` | `ConfirmDialog` for Remove/Unpair/Uninstall/Reset (#1216). `alertdialog` named by title; Cancel focused first; Esc/backdrop cancel; confirm acts at once, never opens the Save bar. |
| `DiffersChip.tsx` | `DiffersChip` "Differs in <n> folder(s)" chip on a Global row; list of folders + value + Open → `buildFolderSettingsUrl(cwd, page)`. Renders nothing without overrides. Per-folder data supplied by the page (19.13). |
| `HelpTip.tsx` | `HelpTip` `?` button, name `About <label>`; tooltip on hover+focus+tap, Esc closes (WCAG 1.4.13); `keyName` + `def` lines. Config keys live here, never in the row. |
| `ItemRow.tsx` | `ItemRow` entity row (S4/S5): icon, title, ONE meta line, status pill, primary action, toggle, ⋮ menu. Group named by title. Optional `onOpen`: title → `<button>` (`item-row-open`, `focus-ring`) with `after:absolute after:inset-0` overlay over `relative` row (pointer, `hover:bg-[var(--bg-hover)]`); `action`/`toggle` wrapped `relative`, `help`/`menu` already `relative`, no z-index → `z-40` popovers paint above later rows; row-click fallback ignores controls. No `onOpen` → DOM unchanged. See change: addons-package-details-dialog. |
| `OptionCard.tsx` | `OptionCard` radio card: title + one summary line (`aria-describedby`); details only when selected (S7). |
| `OverflowMenu.tsx` | `OverflowMenu` ⋮ menu, trigger `More actions for <label>`, Esc/outside press close. Exports `MenuAction`. |
| `PageHeader.tsx` | `PageHeader` title + one sentence (S9); `descriptionHelp` renders the "?" right after that sentence (page context lives here, not in a standalone banner); `actionsRef` slot where `PageActions` portals the page primary action. Header row wraps (`flex-wrap`), title column `min-w-[12rem]` so the title never breaks per letter at 375 px. See change: addons-queue-strip-and-result-banners. |
| `Row.tsx` | `Row` setting row (S1/S2): label + HelpTip + status left, control right, one-line `note`. Exports `NoteTone`; `FlashCtx` (search pulse) file-local; `kit/index.ts` re-exports `Row` only. See change: redesign-settings-ux-and-onboarding. Optional `onHover(bool)` fires on pointerenter/leave of the row element itself (Session cards outline). See change: settings-fixes-r2. Emits `data-field-row` (test-only marker: search-index field row) unless `linkOnly` (status / link-only row binding no setting, e.g. Overview posture rows, "Trust whole networks" link). See change: settings-search-coverage. |
| `Section.tsx` | `Section` (S3): uppercase title + `?` + bordered card with dividers; region named by title. |
| `Segmented.tsx` | `Segmented` radiogroup for 2-4 choices. Optional `disabled` disables every option. See change: settings-fixes-r2. |
| `index.ts` | Barrel: every kit part + `BTN`, `BTN_PRIMARY`, `CONTROL` class recipes. Tokens only; promoted from `mockups/_locate/settings-next.tsx`. |
| `styles.ts` | Shared class recipes `CONTROL`, `BTN`, `BTN_PRIMARY` (one primary per page). |
| `Switch.tsx` | `Switch` (`role=switch`) for every on/off setting. See change: redesign-settings-ux-and-onboarding. Optional `testId`. See change: redesign-settings-ux-and-onboarding. |
| `NumberInput.tsx` | Text-valued number box, unit inside, `invalid`, optional `testId`. See change: redesign-settings-ux-and-onboarding. Optional `placeholder`, `disabled`. See change: redesign-settings-ux-and-onboarding. |
