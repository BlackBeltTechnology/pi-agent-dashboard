# Test Plan — fix-mcp-oauth-gate

All rows use the real OAuth hook and the real MCP routes, with a provider configured and local proof required.

| id | requirement | level | disposition | input | trigger | expected observable |
|----|-------------|-------|-------------|-------|---------|---------------------|
| E1 | Local session with its token | L1 | automated | valid session token, loopback | `POST` each MCP path, and `/mcp?x=1` | 200 with a JSON-RPC result |
| E2 | Local caller without a valid token | L1 | automated | no token / wrong token | `POST /mcp` | 401 with `WWW-Authenticate: Bearer` |
| E3 | Relayed or off-box caller | L1 | automated | valid token; forwarding header / remote ip | `POST /mcp` | 401 from the sign-in gate |
| E5 | Credential rotation does not lock out valid sessions | L1 | automated | 101 distinct wrong tokens, then the valid one, loopback | `POST /mcp` | 429 for the flood; 200 for the valid token |
| E4 | Other methods and look-alike paths | L1 | automated | valid token, loopback | `GET`/`DELETE /mcp`; `/mcpx`, `/mcp/`, `/mcp/operate`, `/mcp/../api/config`, `/%6dcp`, `/api/config` | 401 from the sign-in gate |
