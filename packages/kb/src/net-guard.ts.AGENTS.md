# net-guard.ts — index

SSRF guard (D2/D3/B12), zero deps. `isNonPublicAddress` (net.BlockList + every IPv6-embedded IPv4 form, fail-closed), `makeGuardedLookup` (all answers checked, honours `options.all`), `assertPublicHost`, `guardedFetch` (https-only, manual re-validated redirects ≤3, cumulative byte/time budget, bounded gzip/br/deflate decode, 2xx only). Seams `isBlocked(addr,host)`, `lookup`, `tls` for tests. See change: harden-untrusted-content-ingestion.
