# Test Plan — fix-addons-browse-schema-drift

Stage: design   Generated: 2026-12-16

No spec gaps: the accepted mock (variant 2B) and design.md fix every value.

Levels follow `tests.levels`:
- L1 = vitest `packages/*/**/__tests__/*.test.ts`. Client `.test.tsx` files live in the same `__tests__` dirs; vitest runs them too.
- L3 = Playwright `tests/e2e/*.spec.ts` against the Docker harness.

---

## Scenarios

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|---|---|---|---|---|---|---|---|
| 1 | package-install: Install-all-missing action | equivalence | L1 | automated | 5 strongly-suggested entries (3 inactive) + 10 inactive optional | open the Install menu | items "Install suggested" (count 3) and "Install all missing" (count 13) |
| 2 | package-install: Install-all-missing action | equivalence | L1 | automated | same as #1; one entry with `installed.scope: "global"` in a folder-scoped section | pick "Install suggested", then "Install all missing" | 3, then 13 installs queued in manifest order; the global entry queued with scope `global` |
| 3 | package-browse: Recommended compact | state | L1 | automated | 39 entries, list collapsed (6 rows) | open the Install menu | "Install all missing" present without expanding Show all |
| 4 | package-install: Install-all-missing action | boundary | L1 | automated | (a) every entry active; (b) suggested entries missing | render the section | (a) no Install menu button; (b) menu button shown, no "N suggested missing" text |
| 5 | package-install: Install-all-missing action | state | L1 | automated | every suggested entry already queued or running | open the Install menu | "Install suggested" is `aria-disabled`, with a reason line linked by `aria-describedby` |
| 6 | package-install: Install-all-missing action | error-guess | L1 | automated | menu open | press Esc; click outside | menu closes both times; focus returns to the trigger on Esc |
| 7 | package-install: Duplicate enqueue is a no-op | state | L1 | automated | Install clicked on entry A (queued) | pick "Install all missing", which includes A | A runs exactly once |
| 8 | package-browse: folded install-from-URL | equivalence | L1 | automated | Browse rendered; kit `Advanced` given `toggleTestId="url-install-toggle"` | click the toggle, type `npm:@foo/bar`, press Enter | toggle carries `url-install-toggle` and `aria-expanded=true`; `url-install-form` visible; confirm dialog opens |
| 9 | design: search input tokens | equivalence | L1 | automated | Browse rendered | inspect `package-search-input` | classes include `border-[var(--border-secondary)]`, `bg-[var(--bg-tertiary)]`, `focus-ring`; no `--border-strong` / `--bg-primary` |
| 10 | package-browse: Recommended compact | use-case | L3 | automated | harness dashboard with missing suggested entries | Settings > Add-ons > Browse, open Install menu, pick "Install suggested" | suggested rows show Queued or Installing… |
| 11 | design: visual parity with accepted mock | aesthetics | — | manual-only | built client, dark + light | open Browse | search bar, Install menu, Show all, URL install match `mockups/2026-12-16-addons-search-outline` |
