# Design

Not yet planned in detail; run `plan-proposal` for this change after `desktop-tape-replayer` ships. Findings carried forward from the joint review of the original combined change:

- The SDK's `StdioClientTransport` spawns and kills outside `packages/shared/src/platform/exec.ts` and `process.ts`; use the SDK `Client` over a custom `Transport` on the shared spawn, with `killProcess` on timeout and shutdown.
- Cua Driver is not installed locally; its tool list, headless/no-cursor behaviour, permission reporting and recording are unverified. Install by hand after reviewing `install.sh` and `_install-rust.sh` (`--no-connect --no-modify-path`, plus `--require-signature` if `cosign` exists) and record the real tool list before writing specs further.
- Researched tool surface (`docs/research/needle-desktop-control.md`) may lack launch, close, clipboard, screenshot, find and property read.
- Same-tape portability holds only for tapes with unique selectors and capabilities both backends report.
