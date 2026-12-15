# worktree-init-bus.ts — index

Module-singleton bus for `worktree_init_*` events. `subscribeInitByCwd(cwd,listener)` (only subscribe API; survives refresh/cross-tab) sends `worktree_init_subscribe`/`_unsubscribe` on first/last listener. `dispatchInitEvent(ev)` fans out by requestId AND cwd. `resendActiveCwdSubscriptions()` re-sends subscribe for all active cwds after ws reconnect (server drops subs on close). `setInitSender(send)` injected from App.tsx. `__resetInitBusForTests()` test hook. See change: generalize-worktree-init-hook, friendlier-worktree-init.
