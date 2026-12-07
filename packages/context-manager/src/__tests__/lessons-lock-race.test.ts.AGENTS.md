# lessons-lock-race.test.ts — index

Takeover lock + purge hold (review B2): slower contender interleaved at stat→unlink leaves the faster lock; `releaseLock` token-only; purge keeps the claim at every `rmSync` step. See change: context-manager-kernel. R4 B1: frozen takeover contender keeps faster claim; purge = one rename.
