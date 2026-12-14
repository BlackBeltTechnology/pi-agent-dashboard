# UI plan — add-review-rows-to-question-stack

Mock: `mockups/2026-12-12-review-rows-question-stack/mock.tsx`. Tokens from `packages/client/src/index.css`; no new token.

| Surface | Element | Tokens | States |
|---|---|---|---|
| Header pill | question segment | `--tint-purple-bg`, `--tint-purple-fg`, `--status-needs-you` (icon) | shown when questions > 0 |
| Header pill | review segment | `color-mix(--status-unread 10%, --bg-tertiary)` bg, `--text-primary` count, `--status-unread` icon (`mdiRadioboxMarked`, same as the "To review" lane) | shown when review > 0 |
| Header pill | neutral frame + divider (purple tint lives on the question segment only) | `--border-secondary` | `.question-pill.arrive` ring on new question OR review entry; none under reduced motion |
| Panel | section headings | `--text-tertiary`, 10px uppercase (shipped heading) | "Needs you · N", "To review · N"; empty section omitted |
| Panel | review row | shipped row shell: `--bg-tertiary`, hover `--bg-hover`, `--text-primary` label, `--bg-surface` change chip, `--text-secondary` age | turn finished: `--status-unread` icon + `--text-secondary` text; crashed: `mdiCloseCircle` in `--status-error` + `--severity-error-fg` text (AA on `--bg-tertiary`) |
| Mobile | bottom sheet | shipped sheet (`--bg-secondary`, `--bg-overlay` scrim) | rows `min-h-[44px]` |

Rules cited: Gestalt common region / proximity (sections), WCAG 1.4.1 use of colour (icon + text label carry the reason, not hue alone), WCAG 2.5.8 target size (44px rows on mobile), WCAG 2.3.3 reduced motion (arrival ring).
