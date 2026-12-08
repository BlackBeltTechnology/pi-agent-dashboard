# child-session.contract.test.ts — index

In-process child (E12) on the real AgentSession: parent + child (`SessionManager.inMemory`, kernel + kb-extension), child disposed without `session_shutdown`; parent reindexes once on its own state, `kb_guard_pause 2` holds the call turn + the next, docs `kb_search` answers, registry `slots` is a `WeakMap` and holds no `Map`/`Set`/array. Task 6.3. See change: context-manager-kernel.
