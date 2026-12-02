# background-subagent-cards.spec.ts — index

L3 chat rows vs REAL producer 0.8.1. #F8 `[[faux:subagent-background-wait]]`: `AgentControl wait` over 2 bg ids → `agent-control` with 2 `background-agent-row` (`data-state=completed`, latest `slow inner complete`), no `agent-control-plain`, no raw `[bg-…]`. #F9 `[[faux:subagent-background]]`: finish with no wait → `subagent-mail-card` "Background subagent updates · 1 event", 1 completed row, no `AgentControl(` text, no generic `custom-entry-card`. #F10 same driver: one `subagent-run-card` completed row with result line, no generic entry card. Helper `reveal` opens bursts/tool row. See change: background-subagent-ux.

#F1 (fix) same wait driver: samples `agent-control` rows every 250 ms until the parent tail shows; while the wait blocks no row `data-state=stopped`, running rows titled `Explore`; after return 2 completed rows. Fails on pre-fix code (rows `stopped`, titled `bg-…`). See change: fix-background-subagent-ux-regressions.
