## Why

Typing long prompts is slow, above all on a phone. The dashboard has no voice input. It is also often used from another machine than the one the server runs on, so the microphone is on the client, not on the server.

No single speech engine fits every case. Measurements on our own recordings (see design.md, "Evidence") show tinyasr is private, free and good enough for a reviewed draft, but it drops phrases in some Hungarian speech. Soniox is stronger for Hungarian mixed with English terms, but it is a cloud service. The engine must therefore be replaceable.

## What Changes

- New package `packages/dictation-plugin`: a mic button in the composer, live text while speaking, and one insertion into the draft when the user stops. It never sends by itself.
- **Pluggable speech engines** behind one contract. Two engines ship, so the contract is proven by two very different implementations:
  - `soniox`: cloud, streams from the client straight to Soniox with a short-lived key;
  - `tinyasr`: on-device, WebAssembly in a Web Worker.
  Adding an engine means its own files and one entry in each of two registry lists. Routes, mic button and settings page do not change.
- **Client-side capture.** Audio is recorded on the user's machine behind a replaceable audio-source interface. It never passes through the dashboard server, so a remote server works the same as a local one.
- The server holds the long-lived key, issues short-lived ones, and downloads, verifies and serves on-device model files.
- Core seam `composer-toolbar-action`: the slot, its bounded draft handle and a region above the composer for live text. Its spec moves here from `add-voice-assistant-dashboard-plugin`, which then depends on this change.
- The strict Content-Security-Policy allows compiling WebAssembly (`'wasm-unsafe-eval'`), not JavaScript `eval`.
- Dictation in `add-voice-assistant-dashboard-plugin` (one spawned pi session per dictation, text only after stopping) is superseded.
- Mockup: mockups/2026-12-31-dictation-mic (in this change; option A chosen)

Not in this change: microphone access in the Electron app (`add-electron-mic-capture`), meetings, speaker detection, sending automatically, agents acting on unfinished speech.

## Capabilities

### New Capabilities
- `dictation-engines`: engine contract, registry, selection, fallback rules, the Soniox and tinyasr engines.
- `dictation-control`: mic button, states, live text, insertion, cancel, shortcut, settings.
- `dictation-audio-source`: client-side capture contract, browser source, availability reasons.
- `dictation-credentials`: key storage, short-lived key issuing, model file download and serving.
- `composer-toolbar-actions`: core slot and bounded composer handle (moved from `add-voice-assistant-dashboard-plugin`).

### Modified Capabilities
- `baseline-content-security-policy`: in two requirements, the strict policy's `script-src` also carries `'wasm-unsafe-eval'`.
- `file-and-url-preview`: as a consequence the PDF preview uses the WebAssembly image decoders under the strict policy too; the JavaScript decoders remain for policies that refuse WebAssembly.

## Impact

- New: `packages/dictation-plugin/` (client + server entry, vendored tinyasr WASM with its Apache-2.0 licence).
- Core: `packages/shared/src/dashboard-plugin/{slot-types,slot-props}.ts` and the manifest validator; `packages/dashboard-plugin-runtime/src/slot-consumers.tsx`; `packages/client/src/components/chat/CommandInput.tsx`; `packages/server/src/auth/csp.ts`.
- Guard: `secure-context-scan.test.ts` needs an allowlist entry for the one file that touches `mediaDevices`.
- External: Soniox real-time API (about $0.12 per hour); GitHub raw download of pinned tinyasr model files (30-40 MB each), only after the user chooses them.
- Migration: none. Additive plugin and slot. Rollback: disable the plugin; no stored data depends on it.
- Docs: packages/docs-site/src/content/docs/chat/dictation.mdx (new)
- Docs: packages/docs-site/src/content/docs/chat/composer-shortcuts.mdx
- Docs: screens
- Docs: catalog

## Discipline Skills

- `security-hardening`: cloud key, key-issuing endpoint, microphone, downloaded model files, CSP edit.
- `performance-optimization`: on-device engine must keep up with speech; memory.
- `observability-instrumentation`: key issuing, model download, engine failures.
- `stable-tests`: fake sockets, timers and workers.
- `doubt-driven-review`: the engine contract, before a second engine depends on it.
- `review-code`: before commit.
