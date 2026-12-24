# config.ts — index

Dashboard config loader: `loadConfig()`/`ensureConfig()` read `~/.pi/dashboard/config.json` via `CONFIG_FILE`; owns startup budgets + shared ports. → see `config.ts.AGENTS.md` `AuthConfig.trustedPlugins?: TrustedPluginEntry[]` (`{id, clientSha256?, server?: true}`) = the one operator trust list; `parseTrustedPlugins(raw)` normalizes (string id, 64-hex pin else dropped, `server` only `true`, first id wins); counts as auth content in `parseAuthConfig` presence predicate (`hasTrustedPlugins`). Only `server/src/auth/plugin-trust-store.ts` writes it. See change: decouple-plugins-from-core (task 6.5).

`TlsConfig.acceptBridges` (default false); `parseTlsConfig` yields true only for literal `true`. See change: prove-vault-bridge-tls.

## group-servers-by-identity

`KnownServer.routes[]`; `parseKnownServers` reads legacy + routes shape, host/port mirror = first http route; `toStoredKnownServer`, `knownServersNeedMigration`. Startup never rewrites. See change: group-servers-by-identity.

`CorsConfig.allowZrokWildcard: boolean` (default `false`; only boolean `true` enables; non-object `cors` yields defaults). See change: harden-cors-and-csp-reporting.

`AuthConfig.allowedUsers` / `groupTiers` docs: empty `allowedUsers` + unset `groupTiers` refuses public-IdP login (non-public stays allow-all + warning); `groupTiers` is config-file-only, Settings save keeps it. No parse change. See change: close-security-map-high-findings (D3).

`security?: { trustedTypes?: unknown }` on `DashboardConfig`: `loadConfig()` copies `parsed.security.trustedTypes` RAW (unvalidated; `resolveTrustedTypesMode` validates + warns); never seeded by `ensureConfig()`. See change: enforce-trusted-types-default.

`requireLocalProof` defaults TRUE; parse is boolean-strict (missing/non-boolean → true). See change: close-container-loopback-impersonation (D1).

`liveServer.previewOrigins` kept independently of `previewExposure` (`parseLiveServerConfig` → `preview-origins.ts` `parsePreviewOrigins().value`); invalid tiers dropped individually. See change: serve-live-previews-on-capability-origin.

Optional override keys `namingModelRefs?: string[]` (string array only) and `briefModelRef?: string`: parsed by `loadConfig` only when present + valid; absent by default; never seeded. Consumed via `aliasDefaultRefs` (`model-alias.ts`). See change: extract-roles-from-core (D7, task 2.5).

`keeperLog` gains `retentionDays` (7), `maxTotalBytes` (1 GiB), `sweepIntervalMinutes` (60); new `serverLog.maxBytes` (50 MiB, `DEFAULT_SERVER_LOG`). `parseLogLimit`: explicit `0` kept (= disabled), other invalid → default. See change: harden-log-retention-and-meta-writes.
