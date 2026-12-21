# Rust / Rune port feasibility — client, server, plugins

Research dossier. Explore-only, no impl. Status: CLOSED (verdict: no full port).
Date: 2026-12-21.

## Question

- Q1: port web client (`packages/client`) to Rune (`github.com/anomalyco/rune`)?
- Q2: port server (`packages/server`) + plugins to Rust?

## Rune facts

Source: repo README.md, REACT.md, WEB.md, ELECTRON.md, `crates/rune-kit`, `crates/rune-psychoscript`.

- Pre-release native GPU-rendered Rust UI framework. Targets macOS/Windows/Linux/iOS/Android/web. MIT, © Anomaly.
- Consume: pin `dev` git rev. No PRs accepted (issues only). Fast churn: hundreds of `changelog/unreleased/` entries.
- Model: one owned state `S` + pure `fn view(&S, &mut Cx<S>) -> El`. Handlers mutate `&mut S`. No components/hooks/lifecycle.
- Identity via `.key(..)`. `rune::memo` needs explicit version; no exhaustive-deps lint.
- Layout = Taffy flex/grid builder methods, not CSS.
- Web: WASM → `<canvas>`. Needs WebGPU; CPU 2D fallback (`CpuPainter`). DOM a11y mirror `[data-rune-a11y]`.
- Web: no system font discovery — CJK/emoji/symbols must be bundled.
- Web: find-in-page + browser scroll only in `App::web_document()` mode.
- Web gaps: no native menus, drag-out, built-in HTTP client (use fetch via `spawn_local`), hot patching.
- `El::native_view` hosts NSView/UIView/HWND. Desktop only — no Linux backend (#412), no web.
- `rune-kit`: diff, markdown, mermaid (`rune-mermaid`), tree, table, tabs, virtualized lists, toasts. Markdown renders raw HTML as text.
- `rune-psychoscript`: pure-Rust sandboxed JS VM. Zero-build `.tsx`/`.jsx` → own `@rune/ui` JSX runtime (`ui.h`, `ui.Fragment`). Not React.
- Islands: `rune::web::register_json_island` + JS `mount_rune_island(element, name, propsJson)`. `handle.update(propsJson)`, `handle.unmount()`. Events out via `IslandHost::emit` → bubbling `CustomEvent`. Example `examples/web-react-island`.
- Migration aids: REACT.md, `examples/react-port`. Headless test `Runtime` (`rt.click(key)`, `--snap`, `--tree`).

## Q1 client — measurements

- `packages/client/src` ≈ 200k LOC non-test TS/TSX; 600 `.tsx`.
- Plugin client TSX (31 plugins) ≈ 133k LOC.
- DOM-bound usage (files): monaco 31, `@xterm` 3, `<iframe>` 11 (code-server, canvas pane, mock site, browser plugin), pdfjs 6, `dangerouslySetInnerHTML` 9, mermaid 72. Plus KaTeX, `rehype-raw`.

## Q1 blockers

- Full rewrite TS/React/Tailwind → Rust. `packages/shared` types must be mirrored/codegen.
- Plugin UIs = React components loaded at runtime by `dashboard-plugin-runtime`. Rune web = single WASM. Only runtime UI path = psychoscript (non-React) → every plugin rewritten.
- Monaco/xterm/iframes/pdf.js/raw-HTML markdown need real DOM. Can't live in canvas layout → DOM overlays.
- WebGPU dependency, Safari/iOS web unverified, wasm size, font bundling.
- Lose vitest/Testing Library suites, Playwright E2E (must target canvas + mirror), mock-site loop (`frontend-mockup-loop-dashboard`), Tailwind tokens.

## Q1 verdict

- No full port.
- Viable: hybrid island spike — one hot surface (chat transcript virtual list or diff view) as Rune island inside React. Measure vs current.
- Native/mobile Rune client = separate product, not port.

## Q2 server + plugins — measurements

- `packages/server/src` ≈ 165k LOC non-test; server tests ≈ 277k LOC.
- `packages/shared/src` ≈ 58k; `packages/extension/src` ≈ 34k.
- Plugin `server/` ≈ 64k; plugin `bridge/` + `extension/` ≈ 11k.

## Q2 blockers

- pi = Node/TS. Extension + plugin bridges run inside pi under pi's jiti → must stay TS.
- Server loads `@earendil-works/pi-coding-agent` in-process: `model-proxy/server-model-runtime.ts` (`ModelRuntime`), `pi/pi-core-updater.ts`, `pi/pi-core-checker.ts`, `package/package-manager-wrapper.ts`. Rust needs Node sidecar or reimplement + chase upstream.
- Plugin server entries = `.ts` loaded in-process. Rust has no stable ABI → options: `dylib` (unsafe, rustc-version-locked), WASM component plugins (wasmtime, new SDK), out-of-process JSON-RPC. All = new plugin contract; third-party authors need Rust.
- Client stays TS → protocol duplication. Codegen (`ts-rs`, `typeshare`, JSON Schema) required.
- Dep map with Rust equivalents: fastify→axum, ws→tokio-tungstenite, node-pty→portable-pty, @simplewebauthn→webauthn-rs, @napi-rs/keyring→keyring, jose/jsonwebtoken→jsonwebtoken, acme-client→instant-acme, mailparser→mail-parser, bonjour-service→mdns-sd, web-push→web-push.
- No comparable Rust equivalent: `mammoth` (docx→HTML), `asciidoctor`, `@fission-ai/openspec` (TS CLI) → stay Node.
- Electron ships Node anyway → no runtime saving.
- Server mostly I/O-bound WS/HTTP relay → Node adequate. Gain = memory + single binary, not UX.

## Q2 verdict + alternatives

- No full port.
- Targeted `napi-rs` native modules for profiled CPU hot paths. Existing worker pools hint candidates: `session/session-load-worker-pool.ts`, `attachments/fit-worker-pool.ts`, subagents-plugin `heap-budget.ts`. Candidates: session file parsing, image fit, diff — only after profiling.
- Rust sidecars at existing process boundaries (PTY host, file watcher) w/ small IPC.
- Single-binary goal → Node SEA or Bun, no rewrite.

## Open follow-ups

- Island spike proposal (OpenSpec) if perf motivates.
- Profile server under realistic session load → list napi-rs candidates.

## Sources

- https://github.com/anomalyco/rune (README.md, REACT.md, WEB.md, ELECTRON.md, `crates/rune-kit/README.md`, `crates/rune-psychoscript/README.md`)
