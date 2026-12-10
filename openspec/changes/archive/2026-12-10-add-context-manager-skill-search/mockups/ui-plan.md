# UI plan: Skill search settings

Change: `add-context-manager-skill-search` (specs `skill-search-settings`, design D9).
Live mock: `mockups/2026-12-10-skill-search-settings/` (mock site `#2026-12-10-skill-search-settings`).
All values cite tokens from `ui-contract.md` / `packages/client/src/index.css`; no raw colours.

## 1. Surface

One user-facing surface: a plugin section embedded in **Settings ▸ Extend ▸ Library** (Skills tab), below Skill Atlas.
The feature's other parts (pinned block, `skill_search`, hint) are model-facing and have no UI; `/context status` is text.

```mermaid
flowchart LR
  A["Settings rail: Library"] --> B["Skills tab"]
  B --> C["Skill Atlas (embed, today)"]
  B --> D["Skill search (embed, new)"]
  D --> E["Host Save bar (unified save)"]
```

- **Placement.** `placement: {kind: "embed", page: "library", title: "Skill search"}`. The host draws the section title (kit `Section`) and the "Skill search add-on" switch under the page's Advanced (`EmbeddedPluginSections`); the plugin draws only the body.
  - Rule: Jakob's Law (lawsofux.com/jakobs-law): skill settings sit where skills are listed, next to Skill Atlas.
- **Saving.** Edits are buffered and committed by the host Save bar through `useSettingsDraftSource`, like every settings field.
  - Rule: Nielsen H4, consistency (nngroup.com/articles/ten-usability-heuristics). There is no plugin Save button.

## 2. Anatomy (top to bottom)

| # | Part | Component (runtime kit) | Tokens |
|---|---|---|---|
| 1 | Blocking notices (only when they apply): extension missing, server env wins, file broken | `SettingsNotice` tone `warning` / `error` | `--severity-{warning,error}-{bg,fg,border}` |
| 2 | Scope notice: new sessions only, project file and env precedence, load folder | `SettingsNotice` tone `info` | `--severity-info-*` |
| 3 | **Search-only skills** switch, key `skills.enabled`, Default/Changed pill, reset | `ToggleField` | `--accent-solid` (on), `--border-strong` / `--bg-tertiary` (off) |
| 4 | **Suggest likely skills** switch, key `skills.hint` (disabled while 3 is off) | `ToggleField` | as 3 |
| 5 | **Pinned skills**, key `skills.pinned`: removable chips + "Add a skill" combobox | `FieldShell` (stacked) + chips + APG combobox | chip: `--bg-tertiary`, `--border-secondary`, `rounded-full`; listbox: `--bg-secondary`, `--border-secondary`, active `--bg-hover`; error `--severity-error-fg` |

- **Primary control first among fields.** The switch is the one decision the section asks for. Its hint states the trade-off: about 88K characters per message saved at 190 skills, at the cost of a fitting skill being picked somewhat less often.
  - Rule: NN/g "toggle switch guidelines" (immediate binary setting, labelled by what it turns on).
- **Dependents stay visible but disabled while off.** Fields 4 and 5 show what turning the feature on would use (9 default pins, hint on), with a "Used when search-only skills is on" hint.
  - Rules: Nielsen H1, visibility of system status; NN/g "disabled buttons" (explain why it is disabled).
- **Notice order.** Warnings and errors before the info notice, matching `ContextModeSettingsForm` (Jakob's Law, internal consistency).

## 3. Pinned skills picker

- **Pattern.** WAI-ARIA APG combobox with a listbox popup (w3.org/WAI/ARIA/apg/patterns/combobox):
  - `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`.
  - Arrow Up/Down move, Enter pins, Escape closes.
  - Options carry `role="option"` and `aria-selected`.
- **Offered skills.** Global-scope skills from the server scan: the user's global skills plus globally installed packages, never the server cwd's project skills. Each option shows its source and description, so users recognise skills rather than recall names (Nielsen H6).
- **Free names.** A typed name not in the list offers **Pin “<name>”**, for project skills the global list cannot know.
- **Invalid names.**
  - An installed skill whose name fails pi's rules is listed disabled with the reason (`aria-disabled`).
  - A typed invalid name gets an inline error on Enter or blur, never per keystroke, that states the fix: "Use lowercase letters, digits and hyphens".
  - Rules: NN/g "error-message guidelines" and "inline validation" (rubric 16, 18).
- **Chips.**
  - Order kept: the pinned block lists skills in this order.
  - The remove button is a 24×24 px target (WCAG 2.5.8) named "Unpin <name>".
  - The cap of 50 is shown in the placeholder when reached.
- **Scan failed.** The list is empty and a note says to type a name instead (rubric 19: one way forward).

## 4. States

| State | Trigger | What the section shows | Mock ref |
|---|---|---|---|
| Off (default) | no `skills` key | switch Off + Default pills, dependents disabled | `#…/4/proposed/step-1` |
| On, unsaved | switch flipped | Changed pill, Library dirty dot, host Save bar | `#…/2` |
| Saved | Save | Changed pill stays (key now in the file), Save bar gone | `#…/2` (last step) |
| Pinning | type in picker | listbox with descriptions, free-name option, inline error | `#…/3` |
| Extension missing | `contextManagerInstalled: false` | warning naming the package to install | `#…/4/proposed/step-2` |
| Server env wins | server env `PI_CONTEXT_MANAGER_SKILLS` set | warning naming the variable and value | `#…/4/proposed/step-3` |
| File broken | GET `corrupt: true` | error naming the file; all controls disabled (nothing can be saved) | `#…/4/proposed/step-4` |
| Skill list unreadable | GET `scanFailed: true` | empty list + "type a name" note | `#…/4/proposed/step-5` |
| Installed state unknown | `contextManagerInstalled: null` | no notice (spec: never a false "not installed") | (no frame: identical to Off) |
| Phone (< 768 px) | `useIsPhone` | one column; switch wraps under its label; chips wrap | `#…/locate-phone`, `#…/4` |

## 5. Copy

- **Wording.** Labels name what turns on ("Search-only skills", "Suggest likely skills", "Pinned skills"). The setting key is shown as the kit key chip for users who edit the JSON file.
- **No jargon in hints.** `skill_search` is named because the model will use that word in chat.
- **Strings.** All strings go through the plugin's i18n catalog at implementation (the mock uses English literals).

## 6. Rubric (frontend-mockup-loop §5, 22 items)

Score = passed / applicable, computed from the table.

| # | Check | Result |
|---|---|---|
| 1 | Contrast | pass: theme tokens only; `theme-token-guard` no new violations (disabled controls exempt, WCAG 1.4.3) |
| 2 | Targets ≥ 24 px | pass: chip remove 24 px, input ≥ 30 px; Save is the host's |
| 3 | Visible focus | pass: `focus-ring` on every control |
| 4 | Not colour alone | pass: state pills are text; errors use text + `role="alert"` |
| 5 | Reduced motion | pass: only the kit switch transition |
| 6 | One primary action | pass: host Save bar |
| 7 | Status < 1 s | pass: Save bar Saving / error states (host) |
| 8 | Reversible | pass: Discard and per-field reset before save; toggling back after save |
| 9 | Consistent pattern | pass: runtime field kit, kit Section, host Save bar |
| 10 | Proximity / common region | pass: one embed section, label-control-hint groups |
| 11 | Nothing extraneous | **minor (sev 1)**: with the feature off, nine disabled chips take about 120 px. Kept by user decision (accepted 2026-12-10) |
| 12 | Platform conventions | pass |
| 13 | Persistent labels | pass: picker input labelled by "Pinned skills" (`htmlFor`), placeholder is extra |
| 14 | Single column on phone | pass: `#…/locate-phone` at 375 px |
| 15 | CTA verb | pass: "Save" (host) |
| 16 | Validation on blur / submit | pass (fixed in loop 2: was per keystroke) |
| 17 | Nav ≤ 5 / visible | n/a |
| 18 | Error states the fix | pass |
| 19 | Zero data has one way forward | pass: scan failed → type a name |
| 20–22 | Progress, tables, multi-step | n/a |

**Score: 15 / 16 applicable pass, 1 minor (item 11).** Accessibility floor (1–5): pass.

## 7. Verification notes

- `mock-check 2026-12-10-skill-search-settings --loops 3`: Locate, phone Locate and the two scripted frames pass 3/3 loops.
- **Load budget.** Documents load about 1,070 requests, mostly the real `SettingsPanel` as unbundled dev modules (this mock adds ~10). The site budget in `mockups/mock-site.config.ts` was raised to 1,200 requests (ms unchanged at 3,000), and the load check passes.
- **Decision.** Accepted 2026-12-10 by the user; greyed-out pins stay visible while the feature is off (§6 item 11).
- **Dark theme.** Thumbnails of the shared `SettingsPage` render its stored theme, not the site's Dark switch (helper behaviour, shared by the other settings mock). Theme parity rests on token-only styling plus `theme-token-guard`. Check the Dark switch by eye on the live site.
- **Phone Locate.** It opens on the Library page directly, because the phone settings list did not mount inside the 375 px Locate pane.
- **`check:mockups`.** OK.
