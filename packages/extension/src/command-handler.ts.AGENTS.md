# command-handler.ts — index

Command routing: `!`/`!!` bash, `/compact`, slash commands. → see `command-handler.ts.AGENTS.md` Team `/skill:` route → see `command-handler.ts.AGENTS.md`. See change: add-team-skill-access. `buildDashboardExecEnv` also injects `PI_DASHBOARD_CLI` (absolute, shell-quoted `<node> <server>/bin/pi-dashboard.mjs`; use `eval "$PI_DASHBOARD_CLI" api …`). See change: close-container-loopback-impersonation (D5).

Routing step 8b: `/btw` / `/btw:<sub>` send_prompt text (raw, single- or multi-line, before `parseSendPrompt`, extension dispatch and steer/follow-up buffering) → `options.btw.handlePrompt` via `routeBtwPrompt`; team-confined, image, unknown-subcommand and bare `/btw` answer with `command_feedback` and make no model request. See change: add-btw-side-thread.

`ReloadOutcome` `ok:false` arm gains `busy?: true`; `RELOAD_BUSY_REASON`. `/reload` busy refusal emits `command_feedback {status:"error", message, busy:true}` so the server re-queues. See change: fix-reload-during-run.

`/compact`: `started`, then `completed` / `error` from pi's `onComplete` / `onError` (`ctx.compact()` returns at once and never throws the outcome). Issue #1463.
