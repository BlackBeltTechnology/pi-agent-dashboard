# sudo-credential.ts — index

Sudo prompt constants + clamps (`clampSudoCacheMinutes`, `clampSudoTimeoutMs`, `parseSudoCredentialPrompt`). `clampSudoRememberMinutes(raw, cacheMinutes)`: per-answer `rememberMinutes` → 0..min(cacheMinutes,60), absent = cacheMinutes; run by relay AND bridge. See change: redesign-settings-ux-and-onboarding.
