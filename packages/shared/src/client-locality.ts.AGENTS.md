# client-locality.ts — index

`/api/health` `clientLocality` contract: `ClientLocalityBasis` (`loopback-peer` | `own-interface` | `forwarded` | `other-peer`), `ClientLocality {sameHost, basis?}`, `HealthClientLocalityField`, tolerant `parseClientLocality(health)` (absent/malformed ⇒ `undefined` = older server). UX hint only, never admission; `basis` only for authenticated or genuinely-local same-host callers. See change: add-client-environment-detection.
