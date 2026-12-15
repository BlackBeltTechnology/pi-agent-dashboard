# __tests__/client-locality-health.test.ts — index

Real wired server (`createTestServer`, `os.networkInterfaces` spied, mDNS off): `/api/health` `clientLocality` disclosure split (E6: `basis` only for authenticated or genuinely-local same-host callers, no address), fail-safe `{sameHost:false}` on a throwing interface read (E7), own-interface `sameHost` does not admit a guarded route (E8). See change: add-client-environment-detection.
