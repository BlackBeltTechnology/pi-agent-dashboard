# DOX — packages/server/src/lib/__tests__/fixtures

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `eml-parse-child.ts` | Child of `eml.test.ts` (#X1): parses the `.eml` in argv[2], prints its subject. See change: bump-runtime-security-advisories. |
| `purify-broken-canvas-addon.ts` | Child of `purify-jiti.test.ts` (#E6): every `@napi-rs/canvas` request fails with `ERR_DLOPEN_FAILED`; prints `{svg, requests}`. See change: upgrade-server-libs. |
| `purify-recorded-canvas-addon.ts` | Child of `purify-jiti.test.ts` (#E10): stand-in addon records `Image`/`createCanvas` calls; prints `{kept, sanitizing, control}`. See change: upgrade-server-libs. |
| `purify-under-jiti.ts` | Child of `purify-jiti.test.ts`: prints one SVG sanitized under the server's native loader. See change: strip-only-native-ts-loader. |
