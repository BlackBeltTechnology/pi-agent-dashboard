# dictation.spec.ts — index

Dictation in the composer. See change: add-dictation-plugin. Helper: `helpers/dictation.ts`.

- `dictation.spec.ts`: Chromium fake microphone, scripted Soniox. Live text, one insert, Esc (#F6); no audio or text to the server (#F7); plain-http reason (#F8).
- `dictation-denied.spec.ts`: permission refused, own browser flag (#F8).
- `dictation-strip-stack.spec.ts`: strip above chip tray, dock, card (#F1); phone with keyboard (#F2).
- `dictation-on-device.spec.ts`: tinyasr without server under enforced CSP + Trusted Types (#F5). Stand-in WASM `tests/fixtures/tinyasr-stub.wat`. Skips unless harness has `PI_DASHBOARD_CSP=enforce PI_DASHBOARD_TRUSTED_TYPES=enforce`.
- Capture hangs on macOS without desktop login: drive a Linux browser, `playwright run-server --unsafe` in the Playwright container + `PW_TEST_CONNECT_WS_ENDPOINT`. See `docs/dictation.md`.
