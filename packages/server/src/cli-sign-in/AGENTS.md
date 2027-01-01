# DOX — packages/server/src/cli-sign-in

Server half of the command-line sign-in from chat: in-memory relay, nothing persisted.

| File | Purpose |
|------|---------|
| `relay.ts` | `createCliSignInRelay()`: one slot per session; audience and bridge trust as the sudo relay (`SudoBrowserSeam`); 2 s for `cli_sign_in_able`; links re-checked with `isAllowedSignInLink`; first answer per step wins, undelivered reopens it; 60 s for a lost bridge; ending kept 15 min; `isWaiting()` drives `currentTool: "ask_user"`. See change: add-mid-turn-tool-oauth. |
