# UI plan — add-agent-control-renderer

Live mock: `2026-11-25-agent-control-cards/mock.tsx` — real `ChatView`, `reduceEvent`, `ToolCallStep`, `GenericToolRenderer`, `AgentToolRenderer`, `ui:markdown-content`; replay of the real add-agent-teams-ui session.

## Surfaces → tokens → states

| Surface | Tokens / source | States |
|---|---|---|
| Card frame | `rounded-lg border p-2.5`, bg `color-mix(--bg-secondary, --bg-tertiary)`; border `--border-subtle` / running `--severity-warning-border` / error `--severity-error-border` | complete, running, error |
| Header | verb chip `--bg-tertiary` + `--text-primary`, mdi icon per action; scope `--text-tertiary` 11px | unknown action → raw name |
| Counts strip | dots `--status-working` / `--severity-neutral-fg` / `--status-idle` / `--status-unread`, zero → `--border-secondary` + `--text-muted` | — |
| Roster row | avatar tints `--tint-{blue,purple,green,orange}-*`; id mono `--text-tertiary`; Open link `focus-ring`, stops propagation | running (activity ping, `motion-safe`), queued (#n), asking, done, failed |
| Status / result pill | runtime `StatusPillView` (D12): `SettingsStatusPill icon={null}`, aria-hidden glyph + capitalised label; tables `BG_STATUS`, `BG_RESULT`; unknown → `?` + raw, muted | see spec tables |
| Outcome | `ui:markdown-content` in `--bg-primary` box, clamp `max-h-32` + fade, "Show full result" `--accent-text`; failed → `--severity-error-*` | clamped, open |
| Question callout | `--severity-warning-{border,bg,fg}`, `mdiAccountQuestionOutline` | — |
| Live wait | waited-id chips (no roster, producer ≤0.8.1) or live roster; budget bar `--bg-tertiary` track, `--status-working` fill, `motion-reduce` no transition | degraded, live |
| Messages | mono list; kinds `--accent-text` (tool), `--severity-error-fg` (error); non-array → "Entries not available here" + text result + Open link when `agentId` survived; empty → "No entries" / "No entries in this range" | page, empty, out of range, not available ('Entries not available here' + Open link when `agentId` survived) |
| Error | `--severity-error-*` callout, `mdiAlertCircleOutline`; `managed_child` adds a `--text-secondary` line | — |
| Footer | border-top `--border-subtle`, `--text-tertiary` 11px, `mdiClockOutline` | timedOut, interrupted, nothingToWait, clamped |

## Verification (this pass)

- Rendered dark + light (Playwright), no console / page errors; `tsc -p mockups` clean.
