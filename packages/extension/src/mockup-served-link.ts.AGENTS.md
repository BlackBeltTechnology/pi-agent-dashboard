# mockup-served-link.ts — index

Bridge half of the serve-tool announcement: `createMockupServedLink` sends `canvas_server_declare`, waits ≤ 1500 ms (`RESULT_TIMEOUT_MS`, below the tool's 2 s) for `canvas_server_declare_result`, ignores a later one; `installMockupServedListener` answers neutral `mockup:served` (first listener sets `probe.pending` → `{shown:"canvas"}` / `null`; invalid port/path = unanswered, nothing sent). Shape rules from shared `canvas-server-declare.ts`. Installed in `bridge.ts` next to the base-reservation listener. See change: enable-remote-preview-origins-by-default.
