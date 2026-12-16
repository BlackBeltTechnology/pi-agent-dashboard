# plugin-ws-message-scope.ts — index

`PluginWsMessageScopeEntry` = `{ type, scope: "session" | "non-session", tier: Tier, access?: "read" | "write" }`. `RegisterWsMessageScopeFn` = `(entries) => void`.

Plugin declares its browser→server frames at load via `ctx.registerWsMessageScope`. Host merges entries into core tables at lookup time (`server/src/identity/ws-message-scope.ts` `registerPluginWsMessageScope`; tier overlay in `ws-message-tiers.ts`). Core tables hold no plugin literals; undeclared type fails closed (`operate`, unclassified). `session-list` is core-only.

See change: decouple-browser-plugin-protocol.
