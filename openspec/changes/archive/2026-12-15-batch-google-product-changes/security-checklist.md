# Security checklist — consent-free branches of `changeProducts` (task 1.9)

Rule under review: no edit may raise access without a covering, valid grant.
Seam: `mergeWish` + `changeProducts` in `packages/google-plugin/src/server/connect.ts`.

| Branch (goes to `now`) | Condition | Scope it relies on | Raises access? |
|---|---|---|---|
| Off | `wish[p] === null` | none (removes the product) | No |
| Covered | `grant.status === "ok"` AND `coversProduct(grant.scopes, p, sel)` (level + every option turned on) | the stored, valid grant already holds every scope of `sel` | Within granted scopes only |
| Non-raising | stored `prev` exists AND `levelRank(sel) <= levelRank(prev)` AND no option goes off→on | the scopes `prev` was granted with; any grant status (same as the gmail-plugin "lowering a re-auth-needed account" rule) | No: same or lower level, no new option |

Everything else goes to `consented` → one consent for UNION(granted, required).

Closed bypass: lowering Gmail while turning `filters` on used to skip consent (`!lowering &&`). Now `turnsOptionOn` routes it to `consented` unless the valid grant covers `gmail.settings.basic` (tests E4 "lowering + filters on", ok and `reauth_required`).

Write ordering: preflight (`consent_in_progress`, `clientOf`, `gateClient` incl. disclosure, `oauth` / return target) runs before any write; `now` is written right before `oauth.startFlow` and rolled back if it throws (tests X1, X2). Pre-existing, unchanged: a non-raising level whose scope is not implied by the higher one (Drive read → files) stores the level without a fresh scope; the lease then has no token for it, so access does not rise.
