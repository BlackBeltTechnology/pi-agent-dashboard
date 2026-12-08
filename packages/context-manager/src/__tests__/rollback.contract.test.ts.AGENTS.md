# rollback.contract.test.ts — index

Rollback contract (task 13.7) on the real-`AgentSession` harness + recording host.

- Session 1 `active`: docs and lessons searches, markdown write under a lessons root.
- Flag set off. `/context` with a removed subcommand: exactly one notification, usage naming `status`.
- Byte snapshot of `context_manager/` and the kb store dir unchanged by the command.
- Recording host saw no `closeDb`. `lessons.db` still exists after session end.
- Next session inert: kb-extension doctrine, guard and reindex run; kernel only sends `search`/`fetch`; kb `index.db` moves only through its own reindex.
- Needs `notify` option of `helpers/agent-session.ts`.

Fail-before: old command still ran. See change: context-manager-kernel (task 13.7).
