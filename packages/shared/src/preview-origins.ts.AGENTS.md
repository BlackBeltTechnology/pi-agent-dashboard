# preview-origins.ts — index

Pure `liveServer.previewOrigins` parse + overlap validation (D12). `parsePreviewOrigins(raw)`→`{value,issues}` (per-tier drop, normalise), `resolvePreviewOrigins(cfg,ctx)`→tiers/pool/issues, `formatTierSet`, `previewOriginsConfigChanged`. → see `preview-origins.ts.AGENTS.md`

Default pool: `PREVIEW_POOL_DEFAULT = "18600-18699"` (exactly the 100-port cap). `PreviewOriginsConfig.portPool` is `string | false`: absent → `resolvePreviewOrigins` substitutes the default and runs the reserved-port overlap check on it; `"off"` or an invalid value (issue line only for invalid) parses to `false` → no pool, NO fallback to the default. `ResolvedPreviewOrigins.portPoolDefault` marks a defaulted range; `formatTierSet` prints `3(18600-18699 default)`; `previewOriginsConfigChanged` includes the flag. `mockup-loop` mirrors the constant (parity test). See change: enable-remote-preview-origins-by-default.
