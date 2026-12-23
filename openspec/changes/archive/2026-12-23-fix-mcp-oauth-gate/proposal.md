# Let local sessions reach /mcp when OAuth is configured

## Why

With any provider under `auth.providers`, every local pi session shows the dashboard's MCP server as failed (#1368). The OAuth `onRequest` hook answers `401 Authentication required` before the mcp-server plugin can check the session's bearer token, which only the plugin can verify.

## What Changes

- The OAuth hook skips `POST` on exactly `/mcp`, `/mcp/observe` and `/mcp/control` for a genuinely-local caller (loopback, no forwarding header). The plugin's bearer check still runs on every request, and the request is not marked authenticated.
- The `/mcp` failure throttle no longer refuses a request that carries a valid token.

Out of scope: relayed (tunnel) and off-box callers. They keep the sign-in requirement; a paired device already passes through the bearer hook. This is narrower than the `bypassUrls: ["/mcp"]` workaround, which opens the path by prefix and to every origin.

## Impact

- Security: an unauthenticated local caller now gets the plugin's 401 instead of the hook's 401. No tool runs without a valid token. A relay that adds no forwarding header looks local and also reaches the token check, as it already does on a server without OAuth.
- Lockout: `/mcp` refuses an IP for 60 s after 100 failed attempts, and every local session shares one IP. The token is now checked before that verdict applies, so a flood of bad tokens cannot lock out a valid session. A throttled caller costs one token comparison per request; a valid request clears the IP counter, as before.
- Unchanged limit: with local proof required, MCP tools that go through control-tier REST routes may still be refused by those routes, with or without OAuth.
- Compatibility: no config or protocol change; an existing `bypassUrls` entry keeps working and can be removed.
- Migration: none. Rollback: revert the commit.

## Discipline Skills

- `security-hardening`: the change edits an authentication gate.
- `review-code`: before commit.
