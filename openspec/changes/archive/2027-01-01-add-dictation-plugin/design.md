## Context

The dashboard client may run on another machine than the dashboard server (browser over a tunnel, phone, Electron server window). The mic is always on the client.

Facts checked in this repo:
- Plugin WebSocket routes (`ctx.registerWsRoute`) accept only loopback peers with a loopback `Host` (`plugin-ws-route`). Remote audio cannot use them.
- `connect-src` already allows `wss:` (`packages/server/src/auth/csp.ts`), so a page may open a socket to a speech provider.
- `script-src` in strict mode is `'self'` plus a nonce, which blocks WebAssembly compilation.
- `navigator.mediaDevices` is undefined on plain-http LAN pages. `secure-context-scan.test.ts` enforces an allowlist for its use.
- `ctx.credentials` stores plugin secrets encrypted; `ctx.dataDir` is a private plugin directory.
- The `composer-toolbar-action` slot is specified but not built.

Facts from Soniox docs (read 2026-12-31): temporary keys support `single_use`, `expires_in_seconds` (1-3600) and `max_session_duration_seconds`; creating one needs a key with the "Temporary API keys" permission; browsers pass the key as WebSocket subprotocols `["soniox-api-key", key]`; the `api_key` start-message field is refused from 2027-01-15; the default limit is 10 concurrent streams.

### Evidence

Spike, 2026-12-31, tinyasr `c2e03f2`, single-thread relaxed-SIMD WASM in Node on an M5 Pro under load. 171 Hungarian clips (54 min, one speaker, 30 meetings) and 39 English clips (15 min). Reference = Soniox transcripts, not human-checked.

| | Hungarian WER / CER | English WER / CER |
|---|---|---|
| tinyasr live | 27.7 / 14.7 | 19.0 / 10.9 |
| tinyasr live, `low_cpu` | 26.4 / 12.8 | not run |
| Whisper large-v3-turbo | 23.7 / 10.5 | 14.2 / 7.2 |

- Where Soniox and Whisper agree, tinyasr live is right for 88.5% (hu) and 91.3% (en) of words.
- 14 of 171 Hungarian clips lost over 30% of their text. Gain and padding did not fix it.
- Hint words raised technical terms from 27 to 36 of 41 (whole-recording mode, hand-picked hints, 2 wrong additions).
- Live Hungarian ran at about 1.2x real time per thread with 5 jobs in parallel. Phones are untested.

Laptop, 2027-01-01, the shipped engine code (`low_cpu`, `beam` 4, one thread) on 60 s of Hungarian in Chromium 161, M5 Pro under heavy load (load average 50-70 on 18 cores):

| WASM build | Real-time factor | Slowest 100 ms step | WASM memory | Model load |
|---|---|---|---|---|
| relaxed SIMD | 1.8 | 462 ms | 94 MiB | 0.2 s |
| plain SIMD | 1.3 | 619 ms | 94 MiB | 0.3 s |

Phones are not measured yet (test plan M4).

## Goals / Non-Goals

**Goals:** dictate into the draft; same behaviour with a local or remote server; engines replaceable without touching UI, routes or settings code; the long-lived key never reaches a client; no speech lost to start-up delay or an engine failure.

**Non-Goals:** meetings and speaker labels; automatic sending; acting on unfinished text; engines contributed by other plugins at runtime; engines hosted on the dashboard server (they need a remote-capable audio route); Electron mic access.

## Decisions

### D1. The client talks to the engine; the server prepares it (durable)

```mermaid
flowchart LR
  subgraph Client
    SRC[AudioSource] --> REC[Recorder + buffer]
    REC --> ENG[Engine client]
    ENG --> UI[Live text]
    REC -->|stop| INS[insertAtCursor]
  end
  subgraph Server
    API[prepare route] --> ES[Engine server part]
    ES --> CRED[ctx.credentials]
    ES --> FILES[model files in dataDir]
  end
  ENG -->|prepare| API
  ES -->|temporary key| SX[Soniox]
  ENG <-->|audio / text| SX
```

Alternatives: relaying audio through the server (needs a new remote-capable socket route, adds tunnel latency and server load); one pi session per dictation (spawn delay, no live text).

### D2. One engine contract, two halves (durable)

```ts
// descriptor.ts: plain data, used by both halves and bundled into the client
interface EngineDescriptor {
  id: string;                      // "soniox", "tinyasr"
  label: string;
  processing: "cloud" | "on-device";
  languages: readonly string[];    // BCP-47 codes
  mixesLanguages: boolean;         // several languages in one dictation
  acceptsHints: boolean;
  notes: readonly string[];        // shown in settings, e.g. "Can miss phrases"
  settings: readonly EngineSettingField[];
  assets?: Readonly<Record<string, readonly EngineAsset[]>>; // language → files the host installs and serves
}

interface EngineAsset { name: string; bytes: number; sha256: string; url: string } // url: pinned download source

type EngineSettingField =
  | { kind: "secret"; key: string; label: string; hint?: string; env?: string } // write-only, goes to ctx.credentials; `env`: fallback in the server environment
  | { kind: "text"; key: string; label: string; hint?: string }
  | { kind: "select"; key: string; label: string; options: readonly { value: string; label: string }[] };

interface EngineStatus {
  state: "ready" | "needs-key" | "needs-install" | "installing" | "error";
  reason?: "store-locked" | "key-refused" | "key-lacks-permission" | "install-failed" | "provider-unreachable" | "quota-exceeded";
  message?: string;                                // shown as is, for cases without a reason code
  keySource?: "store" | "environment";
}

interface EngineRequest {
  languages: readonly string[];                    // main language first; more only if `mixesLanguages`
  settings: Readonly<Record<string, string>>;      // values of this engine's `select` and `text` fields
}

interface EngineServer<Ticket> {
  id: string;
  status(req: EngineRequest): Promise<EngineStatus>;
  prepare?(req: EngineRequest): Promise<Ticket>;   // absent: the engine needs no server to start
}

interface EngineClient<Ticket> {
  id: string;
  /** On-device engines: can it run now without any request? */
  readyOffline?(req: EngineRequest, assets: AssetCache): Promise<boolean>;
  /** Fetch what `readyOffline` needs. */
  preload?(req: EngineRequest, assets: AssetCache): Promise<void>;
  open(opts: EngineOptions<Ticket>, sink: (e: EngineEvent) => void, signal: AbortSignal): Promise<EngineSession>;
}

interface EngineOptions<Ticket> extends EngineRequest {
  hints: readonly string[];
  prepare(): Promise<Ticket>;                       // fresh ticket per call, so an engine can reconnect
  assets: AssetCache;                               // files kept in the browser by the host: `load` / `has` for descriptor assets (authenticated, size-checked), `loadBuilt` / `hasBuilt` for files of the client build
}

interface EngineSession {
  push(frame: Float32Array): void;                  // mono, 16 kHz, [-1, 1]
  finish(): Promise<{ complete: boolean }>;         // false: the last words may be missing
}

type EngineEvent =
  | { type: "partial"; text: string }               // replaces the previous partial
  | { type: "final"; segment: FinalSegment }        // { id, text, startMs, endMs }
  | { type: "replace"; segments: FinalSegment[] }   // engine re-decoded its finals
  | { type: "backlog"; seconds: number }            // how far recognition is behind the audio
  | { type: "error"; code: "auth" | "network" | "quota" | "unsupported" | "internal" };  // the engine gave up; nothing follows
```

- The host never branches on an engine id, and treats a ticket as opaque JSON.
- `prepare` is a function, not a value: a single-use key cannot serve a reconnect. An on-device engine never calls it, so it also works while the server is unreachable.
- `replace` exists because tinyasr may rewrite all committed words at finish.
- Downloading, hash check, serving and size display are host code driven by `assets`. The assets route serves only files in some registered descriptor, by SHA-256.
- A new field kind would be a contract change. The three kinds cover the known engines.
- `select` and `text` values live in the plugin config under `engines.<id>.<key>`; `configSchema.json` leaves `engines` open for string values and reach both halves. Secrets reach only the server half.
- Descriptors are bundled with the client and the last known plugin config is kept in `localStorage`. With `readyOffline`, an on-device engine starts although the server is unreachable. "Installed on the server" and "ready on this device" are separate states; choosing an on-device engine, also as fallback, preloads it on that device.
- Why the mic is unavailable is decided by the host from four inputs: audio source, engine state, language support, access tier. It is its own closed list, apart from `EngineStatus`.
- Cancel = abort the signal. There is no second teardown path.
- An engine is `src/shared/engines/<id>.ts` (descriptor), `src/client/engines/<id>/` (client half and its conformance harness with a fake transport) and `src/server/engines/<id>.ts`, plus one entry in the client list and one in the server list. A test fails when the lists differ. Client code sits under `src/client/` because `scripts/check-client-sinks.mjs` scans only there.
- The conformance suite imports the harness from each registered engine, so a new engine brings its own fakes and the suite is not edited.
- Runtime registration by other plugins is left out until someone needs it.

Alternative: a speech-provider abstraction in core. Rejected: one consumer today.

### D3. Buffer first, connect second

Recording starts as soon as the mic is open. Frames go to an in-memory buffer (16-bit, about 1.9 MB per minute) and are replayed when the engine is ready. The same buffer feeds a retry or a fallback. It is dropped once the text was inserted, discarded or cancelled, and is never written to disk. Limit 10 minutes per dictation, with a warning in the last 30 seconds.

### D3a. The dictation outlives its component

One controller per page, in plugin module state, owns capture, buffer, engine session and pending text, keyed by composer: session id, or `folder:<cwd>` for the folder page's composer, which has no session yet (`DirectoryHomeView.tsx`). Chats embedded by plugins (`chat-view-primitive.tsx`) pass no `composerKey` and do not render the slot: they have their own draft for the same session and would collide. Only one composer captures at a time. A dictation whose capture ended may still be finishing while another composer starts. The mic and strip only render it. When the composer unmounts or switches session, or the page is hidden, capture stops and the controller finishes what was recorded, including retry and fallback. The text waits for that session's composer. Closing or reloading the page loses it.

### D4. Live text is a preview; the draft changes once

Partials and finals render in a strip on top of the composer stack (order: strip, canvas chip tray, dock, card; so the tray stays directly above the dock and the dock joined to the card, as `auto-canvas` and `composer-dock` require; mockup option A, chosen by the user on 2027-01-01; a popover at the mic was rejected because it covers the chat and is narrow). The toolbar claim renders it into a region the slot provides (`aboveComposer`, an element in the normal layout flow that `App.tsx` renders before `composer-stack-anchor`, and the folder page before its composer), so mic and strip are one component with one state and no second slot is needed. On stop, the final text goes into the draft with one `insertAtCursor` call. So recognition never overwrites what the user typed meanwhile, and the draft never holds unfinished text.

The mic control keeps the textarea focused (`onMouseDown` prevents default, as the Stop button does), and the handle falls back to the last known caret when focus moved elsewhere.

When `finish()` reports `complete: false`, the text is still inserted and the strip stays with "The last words may be missing" until dismissed or the next dictation.

If the engine fails midway, the user may insert what was recognised so far or retry from the buffer.

### D5. Fallback never widens where audio goes (durable)

No automatic switch by default. The user may choose a fallback engine. A switch from on-device to cloud always asks first, each time; cloud to on-device may be automatic and is shown. Only a ready fallback is used. While the question is open the recording stays in memory; "no" leaves the same choices as having no fallback.

### D6. Engine choice: server default, device override

The plugin config holds the default engine, language, hints and fallback. A device override lives in `localStorage`, so a phone can use Soniox while a laptop uses tinyasr.

### D7. Soniox engine

- `prepare` (`POST /api/plugins/dictation/prepare`) mints a key with `usage_type: "transcribe_websocket"`, `single_use: true`, `expires_in_seconds: 60`, `max_session_duration_seconds: 660`.
- Key source: `ctx.credentials`, else `SONIOX_API_KEY` from the server environment.
- Client sends the subprotocol pair, then `stt-rt-v6`, `pcm_s16le`, 16 kHz, 1 channel, `language_hints` (all chosen languages), `context.terms`.
- `is_final` tokens build finals; the others form the partial. On stop: 200 ms of silence, `{"type":"finalize"}`, wait for `<fin>`, close. The 5 s limit starts when all buffered audio was sent, so a late connection never cuts text short; the strip shows "Finishing" meanwhile.
- The response of `prepare` is `Cache-Control: no-store`.
- How fast buffered audio may be replayed is not documented and not measured yet (test plan M5); the engine replays at 10 times real time. Marker tokens are never shown.
- Live check, 2027-01-01, with an organisation key that has neither permission: creating a temporary key is answered with 403 and reported as `key-lacks-permission`; a real-time connection accepts the key as subprotocol, opens, and then sends 403 `permission_denied`, which the client reports as `auth`.
- Diarization and endpoint detection stay off. The user decides when dictation ends.
- Connecting may take 10 s. A lost or failed connection is retried once with a fresh key and the buffered audio; then it counts as failed.
- An authentication error arrives as a message after `onopen`, not as a failed handshake.

### D8. tinyasr engine

- Pinned to `c2e03f26442ab2e4b9e14c3919a85eede2f86d84`, the measured commit. WASM (relaxed and plain SIMD, about 0.9 MB each) is vendored with LICENSE and a provenance file. WASM and models are upgraded together only.
- Models are not shipped. After the user confirms the size, the server downloads from the pinned commit, checks size and SHA-256 against a checked-in manifest, and renames atomically into `dataDir`. They are served at a content-addressed path.
- The page, not the worker, loads files: its fetch carries the device bearer header, which a worker fetch would not. The client checks the size only: the server verified the hash, and the client already trusts that server for its code. (`crypto.subtle` is missing on plain-http pages.) The bytes are kept in IndexedDB (Cache Storage needs a secure context) and passed to the worker. The worker makes no requests.
- The worker script and the capture worklet are emitted by the client build under `/assets/`, the only worker path the Trusted Types policy accepts besides `/sw.js` (`packages/client/src/lib/security/trusted-types.ts`). `client-trusted-types` wants app code to use a named policy, and plugins cannot reach `trustedWorkerUrl` today. So `dashboard-plugin-runtime` gets a small seam for it, filled by the client at start; the path rule itself does not change. The `new Worker(` line carries the reasoned exemption that `scripts/check-client-sinks.mjs` asks for.
- It runs in a Web Worker: single thread, `low_cpu`, `beam` 4. The threaded build needs cross-origin isolation, which would affect embedded previews.
- The worker is ended after 5 idle minutes (about 90 MiB).
- Worker and worklet scripts cannot be kept in IndexedDB (Trusted Types takes only `/assets/` URLs), so they are loaded once when a composer mounts and then come from the HTTP cache. The worklet is loaded through an `OfflineAudioContext`: assets vary by `Origin`, and the cached copy of a plain `fetch` does not match a worklet load. Found by test F5 with the server gone.
- If it falls more than 5 s behind, the panel says so. No audio is dropped.
- One language per dictation: the main language, which picks the model file.

### D9. Hints

Terms from settings, plus optionally the folder name and git branch. At most 100 terms of 64 characters, deduplicated, control characters removed; folder and branch names are untrusted input. Settings state that a cloud engine receives them. Draft and chat content are never used as hints.

### D10. CSP

Add `'wasm-unsafe-eval'` to the strict `script-src`. It allows WebAssembly compilation only. Alternative: serve the worker from a plugin route with its own policy. Rejected: the Trusted Types policy refuses worker scripts under `/api/`, and `new Worker(url)` cannot send the bearer header paired browsers rely on. The live requirement "Policy directive set" allows no other script source, so the delta changes it too. Runtime plugin loading is not affected. The PDF preview is: pdf.js fell back to its JavaScript image decoders under the strict policy and now uses the WebAssembly ones (found by the browser suite on the pull request; spec `file-and-url-preview`).

### D11. Audio source is an interface

```ts
interface AudioSource {
  id: string;
  availability(): { ok: true } | { ok: false; reason: "insecure-context" | "unsupported" | "blocked-by-app" };
  /** Rejects with MicError. */
  open(onFrame: (f: Float32Array) => void, signal: AbortSignal): Promise<{ label: string; ended: Promise<EndReason> }>;
}
type EndReason = "stopped" | "device-lost" | "stopped-by-app";
type MicError = { code: "permission-denied" | "no-device" | "in-use" | "refused-by-app" | "start-failed" };
```

This change ships the browser source (`getUserMedia` + `AudioWorklet`, resampled to 16 kHz). `add-electron-mic-capture` adds a second source. Engines cannot tell them apart. Until then the browser source recognises the Electron app and answers `blocked-by-app`, so the user is not told to change a permission that has no switch.

### D12. Route access

Declared in the manifest's `routeTiers`; an undeclared route would silently need `operate`.

| Route | Tier | Extra check |
|---|---|---|
| `GET status`, `GET assets/:sha/:file`, `POST prepare` | `control` | none: whoever may prompt a session may dictate |
| `POST install`, `PUT/DELETE credential` | `operate` | `ctx.identity.hasOperateAuthority`, absent = refuse |

The extra check matters because the tier gate lets trusted-network callers without credentials through. An observe-only device gets the "unavailable" state.

The prepare limit counts per principal (`ctx.identity.principalOf`), else per peer address. Plugins cannot see the paired-device id, so paired devices behind one tunnel share a limit; accepted.

### D13. Keys

The slot handle offers `onKey(handler)`. The composer asks it first, before its own `Esc` handling (history recall, cancel of a pending prompt); a handler returning true consumes the key. The mic and the strip handle the same keys on their own elements. So `Esc` and the shortcut work wherever focus is inside the composer, mic or strip; outside, the strip's Cancel button remains. No document-level listener, because `Esc` means other things elsewhere on the page.

### D14. Plugin API version

The slot, its props and the worker-URL seam change the recorded plugin host API: a MINOR bump of `PLUGIN_HOST_API_VERSION` with a new snapshot (`scripts/host-api-surface.mjs`) and the version assertion in `host-api.test.ts`.

### D15. Review findings (2027-01-01)

Contract review (task 2.4) and security review (task 4.4), each by a reviewer with no part in the code. Fixed, every one with a test that fails without the fix:

- Waits inside `open` ignored the abort signal: a cancelled or stalled model load blocked tinyasr until a reload, and a worklet load that hung kept the microphone on. Every wait now ends with the signal; the conformance suite cancels while opening.
- Soniox: audio handed to a full socket counted as sent, so the 5 s limit could end a dictation before its audio left the device. The engine now watches `bufferedAmount`; audio that does not move for 10 s counts as a lost connection.
- A fallback that hears nothing no longer erases what the first engine recognised: the text is offered.
- After a reconnect or a second failure the longer text already shown is kept.
- The prepare limit was per address on the real server, because the host's own limiter also reads a route's limit. The key function is now part of the route's limit; an IPv6 /64 counts as one address.
- A failed recognition ends the worker; settings of an engine reach its readiness check; the fallback check waits 3 s at most; a trial of a new key is logged.

Accepted: a recogniser that opens the microphone itself (e.g. the browser's own) does not fit the contract.

Open, outside this change: `hasOperateAuthority` accepts any login session without looking at its tier, and the tier gate does not compare tiers for callers on a trusted network. So a user limited to `control` can, from a trusted network, do what needs `operate`, here as on the other plugin routes that use the pair. The fix belongs in the host.

## Risks / Trade-offs

- [tinyasr drops phrases silently] → live text is visible; the draft is never sent automatically; settings say so next to the engine.
- [tinyasr is days old and moves fast] → pinned, hash-checked, vendored WASM.
- [A stolen temporary key] → single use, 60 s, capped session; minting needs the same access as prompting and is rate-limited.
- [Anyone who may use the dashboard can spend Soniox credit] → rate limit and session cap; the plugin can be off; usage is logged without text.
- [Slow phones] → `low_cpu`, backlog warning, per-device choice.
- [`'wasm-unsafe-eval'` widens CSP] → only useful to an attacker who already runs script.
- [Two changes edit the same slot] → the slot spec lives only here.

## Migration Plan

Additive. Land the slot, then the plugin with Soniox, then tinyasr. The plugin is off until an engine is ready. Rollback: disable the plugin, or revert; leftover files in the plugin data directory are harmless.

## Open Questions

None that change scope. Phone speed is checked by hand after the merge (test plan M4) and then goes into the user documentation.
