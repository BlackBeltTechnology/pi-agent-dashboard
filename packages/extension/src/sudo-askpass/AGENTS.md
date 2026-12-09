# DOX — packages/extension/src/sudo-askpass

Bridge half of the sudo credential prompt. Files in this directory. One row per source file (only rows touched by recent changes listed).

| File | Purpose |
|---|---|
| `controller.ts` | Askpass controller: pending prompt, per-session password cache, `sudo_credential_response` handling. `onResponse` clamps the per-answer `rememberMinutes` with `clampSudoRememberMinutes(m.rememberMinutes, cfg.cacheMinutes)` (never above `cacheMinutes`/60; 0 or `cacheMinutes` 0 caches nothing; absent = `cacheMinutes`). Final sudo invocation never cached. Test AE114 (`__tests__/sudo-askpass-cache.test.ts`). See change: redesign-settings-ux-and-onboarding. |
