# secure-context.ts — index

`randomUuid()` / `copyText()` — non-secure-context safe (v4 from `getRandomValues`; textarea+`execCommand` fallback). Re-exported from the barrel; client utils re-export it. `writeText()` pending > 500 ms (`WRITE_TIMEOUT_MS`) ⇒ textarea fallback. See change: audit-plugin-bundles-non-secure-context.
