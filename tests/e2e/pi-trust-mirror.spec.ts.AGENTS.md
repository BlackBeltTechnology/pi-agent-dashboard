# pi-trust-mirror.spec.ts — index

L3 spec (test-plan F5/F6): pinned folder shows `mcp-folder-trusted-dashboard`, appears in `/settings/access` effective list and in the container snapshot `pi-trust-mirror.json`; unpin withdraws it everywhere. Bridge decision itself is L1 (`packages/extension/src/__tests__/project-trust.test.ts`). See change: mirror-dashboard-trust-to-pi.

F6 (live) (#F12): pins with `piTrust:false`, confirms `scope: "session"` over a page-opened WebSocket (`askOverPageSocket`, waits for `grant_channel`), restarts, unpins in `finally`. See change: worktree-init-confirm-over-ws.
