# UI plan: KB page in Folder settings, and resolving stale rows

Design source: `redesign-settings-ux-and-onboarding` (Folder settings shell, ui-plan §2/§4, STYLE LOCK S1–S6) and root `ui-contract.md`. Tokens only.

Mocks (live, mock site :5299):
- `2026-12-08-kb-folder-page`: Locate (+ phone) · 1 page (Current vs Proposed) · 2 unsaved edits · 3 worktree bootstrap · 4 search (scripted) · 5 phone
- `2026-12-08-kb-stale-resolve`: Locate (+ phone) · 1 card slot (scripted) · 2 sidebar slot · 3 start → visible session (scripted) · 4 page row (stale / resolving) · 5 confirm states · 6 phone (scripted)

## Surfaces → tokens → states

| Surface | Parts | Tokens | States |
|---|---|---|---|
| Folder settings › Add-on settings › Knowledge base | NextSettings shell, rail item with warning pill `N` | rail recipe; `SettingsStatusPill` warning | stale>0 / 0 |
| Index section | Row + status pill + Reindex now (BTN) | `--severity-{success,info,error}-*`, BTN secondary | up to date / indexing N of M / index failed / not indexed |
| Stale rows row | Row + warning pill + Resolve… / Open session | `--severity-warning-*` | stale / resolving / none |
| Sources | ItemRow (kind icon, mono ref, meta, ≤1 pill, Trust… action, ⋮) | `--severity-warning-*` (Not trusted, Outside folder), `--severity-error-*` (Failed) | trusted n/a / untrusted / outside / failed |
| Files and storage | Advanced + 3 stacked Rows (keys in HelpTip) | CONTROL recipe | collapsed / open |
| Try a search | TextInput + Select + BTN; hits list (rank, mono path, lane pill, score) | `--text-secondary`, neutral pill | idle / results / empty / error / needs reindex |
| Bootstrap | Section "Settings file", one Row, 2 BTN | `--severity-info-fg` note | origin ≠ project |
| Save bar | shell SaveBar, label "Save and reindex" when sources/globs changed | shell recipe | clean / dirty / saving / error |
| KB slot stale button | sibling `button` after SlotPill (before card reindex control) | `--severity-warning-*`, 44 px < sm, 32 px ≥ sm | stale / resolving (spinner, opens session) / hidden at 0 |
| Resolve confirm | real `Dialog` (`ui:dialog`), facts `dl` | `--bg-tertiary` fact box, `--severity-warning-fg` notes, `--accent-solid` primary | ready / no fast role / no baseline only / offline / counting |

## TEST: expert-UX protocol (proposed side)

Accessibility floor (gate):
- contrast: severity tokens pass per ui-contract in base dark/light;
- target size: stale button 44 px on touch;
- focus: `focus-ring` on every control;
- colour is never the only channel: icon + count + accessible name;
- reduced motion: the spinner uses `motion-safe:animate-spin`.

Result: **5/5 pass**.

Heuristic rubric, 22 items scored yes/no: **20/22**. The 2 fails are below.

| # | Severity | Finding | Fix / decision |
|---|---|---|---|
| F1 | 2 | The stale badge (stats, 46 on this repo) and the dialog count (triage, 37) disagree: a mismatch between system and real world | Dialog shows the triage number; task 2.4 aligns `countStale` with the lint set |
| F2 | 1 | Auto-opening the spawned session moved the user away from the card they clicked (user control) | FIXED per user 2026-12-08: stay put, success toast with Open; spinner button also opens it |

PURE friction for the task "resolve stale rows from a card":
1. click ⚠ 37 (green)
2. read the confirm (green)
3. Start session (green)
4. watch the session (yellow: waiting depends on model latency)

Worst step: yellow.
