# WorktreeInitChip.tsx — index

Presentational worktree-init status chip (variant A/D1). running → `⚙ Initializing… · {elapsed}` + slim indeterminate bar + ghost lastLine + collapsed `<details>` log; done → green `✓ Initialized`; failed → red `✕ {label} · {code}` + Retry + opt-in log (sticky). `variant` manual/auto. Reused by button, session-card sub-state, stack. See change: friendlier-worktree-init.

fix-folder-card-pill-contrast: colour-free — spinner arc/bar/labels/elapsed/last line inherit `currentColor` from the hosting banner (no palette class, no `--text-muted`/`--text-tertiary`); glyphs `mdiCheckCircleOutline`/`mdiAlertCircleOutline`/`mdiReplay` replace `✓ ✕ ↻`; failure code on its own 11px mono line; Retry `border-current` 12px on its own row; log `<pre>` `--text-secondary` on `--bg-code` 11px; `compact` prop removed. See change: fix-folder-card-pill-contrast.

fix-worktree-init-chip-overflow: chip fits its banner — running/failed roots `flex flex-col w-full max-w-[420px]`/`[460px]` (no `inline-flex`, no `min-w-[240px]`); ghost `max-w-full` + ellipsis; `<details>` `max-w-full`; `<pre>` + failure message `[overflow-wrap:anywhere]`. Body copy (elapsed, ghost, failure message, `<pre>`) `--text-secondary`; chrome (label, glyphs, toggle, Retry) still inherits. Log toggle 12px underlined; Retry `tap-target`; failure message 11px. New testids `worktree-init-elapsed`, `worktree-init-message`. See change: fix-worktree-init-chip-overflow.

`run.approval` (`refused`/`unconfirmed`) → failed shape, `mdiShieldAlertOutline`, title `approvalFailureTitle`, plain 12px sentence, no code. See change: worktree-init-confirm-over-ws.
