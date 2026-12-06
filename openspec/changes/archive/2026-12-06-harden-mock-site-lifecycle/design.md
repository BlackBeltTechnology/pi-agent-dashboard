# Design: harden-mock-site-lifecycle

All paths are under `packages/mockup-loop/` unless stated. Line numbers are at `develop`
on 2026-12-05.

## Evidence (verified against code)

| Reported symptom | What the code does today |
|---|---|
| `a mock site is already running on port N` (4×) | `children` is `Map<port, ChildProcess>` (`src/mock-site-serve.ts:24`); start refuses when the port key exists (`:125`). The root the site serves is not stored anywhere, so the tool cannot offer "reuse" to a caller that asks for the same project. |
| `port N is busy` (3×) | `portInUse()` binds the port itself (`:67-72`, used `:135`). A child that is up but not yet registered looks "busy": `children.set` runs only after readiness (`:165`), and the spawn happens earlier (`:148`). Two overlapping calls therefore fail the second with "busy". (Inferred from the code; the log lines do not show overlap.) The check-then-spawn pair is also racy across processes: `--strictPort` makes a lost race a plain failure (`:148-160`). |
| `not ready within 30s` (1×) | One fixed `READY_TIMEOUT_MS = 30_000` (`:17`), polled every 200 ms with a 2 s probe (`:53-65,162-173`). The failure text contains only the last 2000 chars of child output (`:157,173`), no stage and no load figure. The asserted text lives in `src/__tests__/mock-site-start-timeout.test.ts`. |
| Blank page, `504 Outdated Optimize Dep` | Vite answers `504` with `statusMessage "Outdated Optimize Dep"` for a request that carries an old optimizer hash (`node_modules/vite/dist/node/chunks/dep-Dm0c1Wj2.js:37396-37401`, Vite 6.4.3 only; peer range is wider). Our entry module is `await`ed at top level with no `catch` (`site/main.tsx:4-10`), so a failed import ends in an empty `#root`. |
| Stale optimizer cache | The plugin sets `cacheDir = <root>/node_modules/.vite-mock-site` (`src/mock-site/plugin.mjs:100`), the same directory for every start of that `node_modules`. The generated config is hashed per root exactly because `node_modules` can be a shared symlink (`src/mock-site/env.mjs:196-203`), but the cache dir is not. Two servers (two worktrees, or one root on two ports) therefore re-bundle `deps/` under each other, the textbook cause of "Outdated Optimize Dep". The repo's own `node_modules/.vite-mock-site/` holds 39 generated configs, so sharing is real. |
| `optimizeDeps.entries` frozen at start | `entries` is computed once in `config()` (`plugin.mjs:107`). A mock added later brings new bare imports; Vite then discovers and re-optimizes at runtime, which invalidates hashes held by open pages (memory: "stale after adding new mock files"). |
| Stale module after edits | `mock.tsx` `add`/`unlink` invalidate the virtual mocks module and send `full-reload`; `change` is handled only for `decision.json` (`plugin.mjs:145-157`). By reading, an edit has no accepting boundary and ends in a full reload, so the reported "keeps the stale module" is **not confirmed by code**. Memory says it happens (global failure entry, port 5299). See D8. |
| Wrong root in a remote / server-hosted session | `serve_mock_site.execute` takes `(_id, params)` only (`src/extension.ts:354`) and `startMockSite` resolves `dir` against `process.cwd()` (`mock-site-serve.ts:122`); `serve_mockup` reads `ctx.cwd` (`extension.ts:274-275,295`). |
| Nothing survives a resume | No timer, no health probe after readiness; cleanup is shutdown-only (`extension.ts:640-648`). The LAN URL is computed once (`mock-site-serve.ts:166`). |
| Test timeouts at ~35 s | `mock-site-serve.test.ts` has per-test limits of 60–90 s (`:115,158,173,184`) over a package default of 30 s (`vitest.config.ts`). I could not find the two ~35 s failures in `/tmp/pi-test.log`; treated as reported. Their assertions (`:135,145,181`) are being moved to `*.budget.test.ts` by `migrate-budget-assertions` (inventory rows B-mockup-04..06). |
| Tier-5 remote frame | A tier-5 `/preview/<pid>/` response carries `sandbox allow-scripts …` without `allow-same-origin` (`packages/server/src/live-server/live-csp.ts:51-58`, `sameOrigin` only for origin-bound capabilities); the site already degrades there (spec "Site degrades visibly in an opaque frame"). Page code can neither use `sessionStorage` nor make a credentialed or preflighted request. |
| Host base reservation | Reservations belong to the bridge connection and are dropped on socket close (`packages/extension/src/preview-path-link.ts:1-8,30-33`). |

## Reproduction outcomes (tasks 1.1-1.4, recorded at implementation)

Real Vite 6.4.3, two throwaway roots sharing the repo's symlinked `node_modules`, headless Chromium, loaded through `startMockSite`:

- **1.1 shared cache: reproduced.** With the shared `cacheDir`, two sites loaded in turn produced `504 Outdated Optimize Dep`
  on `react_jsx-dev-runtime.js` and `react-dom_client.js`. With the per-root cache (D6) the same run has no 5xx
  (`mock-site-lifecycle-browser.test.ts`, "1.1").
- **1.2 edit / add propagation: NOT reproduced.** An edited `mock.tsx` shows within 5 s (full reload), an added mock with a new
  bare import (`zod`) renders within 5 s with no `504` and the same site pid; the same holds for a mock under
  `openspec/changes/<c>/mockups/` once `openspec/changes` exists at start (the watcher adds existing roots only). **Tasks 5.1 and
  5.2 are therefore not needed**; the regression guards stay (`mock-site-lifecycle-browser.test.ts` "1.2",
  `tests/e2e/live-preview/mock-site-lifecycle.spec.ts` MF4). The stale-mock memory entries are retired (task 7.4).
- **1.4 stale cache at start: reproduced, but only for a cache that is stale ON DISK.** Rewriting `deps/_metadata.json`
  (bad `browserHash`, bad `fileHash`, garbage JSON, deleted, a wrong `src`) all start clean (`200`): Vite discards or
  re-derives it. A dep FILE deleted while the metadata still lists it answers `504 Outdated Optimize Dep` for the CURRENT
  hash on a fresh fetch, until the launcher is restarted with `--force`. The `warm` stage (D5) stays, with this as its
  fixture; at runtime Vite serves already-transformed deps from memory, so the on-disk case only shows after a restart.
- **T3 (current hash reachable): yes on Vite 6.4.3.** Vite compares the PER-DEPENDENCY hash
  (`metadata.optimized[dep].browserHash`, not the global `metadata.browserHash`, which differs once discovery adds a dep), so the
  plugin reads the hash per dep file (`environments.client.depsOptimizer`, older `_depsOptimizer`); unreachable on another Vite
  ⇒ `degraded` only, no runtime restart.

## Decisions

### D1. A site registry, not a port map
Keep `children` (tests import it, `mock-site-serve.test.ts:16,36,37,64`) and add
`sites: Map<port, Site>` with `{ child | null, root, rootId, lan, base, startedAt, stage,
ready: Promise<ServeResult>, owned }`. A `Site` is registered when the start begins, so a
second caller for the same root awaits `site.ready` (shared start) instead of seeing "busy".
`children.set` also moves to spawn time (today `:165`), so `stopAllMockSites`, the
`process.once("exit")` hook and `session_shutdown` (`extension.ts:640-648`) reach a site that is
still starting. `stop` on a starting site aborts the start and kills the child.
`rootId = sha256(realpath(root)).slice(0,16)` from ONE helper (`src/mock-site/root-id.mjs`)
imported by the serve module, `env.mjs` and the plugin. The generated-config file name keeps
its existing hash of the unresolved `root`, 8 hex (`env.mjs:200,203`); the plugin receives the
unresolved `projectRoot` (`plugin.mjs:67-68`), so only the helper calls `realpath`. A test
asserts a symlinked and a real path give one `rootId`. The test module exports a reset for
`sites` next to the existing `children.clear()`.

### D2. Reuse identity, adoption and reservation continuity
Reuse a site when `rootId` matches, its `lan` covers the request (a `lan:true` site also serves
a loopback request without restart) and its base equals an explicit `base`. A request **without**
`base` matches any base, so a bare repeat start reuses a site running under a host-reserved base
(the normal remote case, Evidence "Host base reservation"): no restart, no second process, and
the result carries the "not re-verified" note below. An explicit `port`
that differs from the running site's is an error naming the running port (explicit-port contract
kept). An **owned** site whose `lan` or explicit `base` does not match is stopped once and
restarted; an **adopted** site with a mismatch fails naming the mismatch and its owner.
To recognise a site started by another pi session or by `npm run mocks`
(`src/mock-site/serve-cli.mjs`), the plugin adds `GET <base>__mock/health`
(`{mockSite:true, rootId, base, lan, startedAt, optimizer, pageErrors, pid}`; D12 for what a
non-loopback peer sees), next to the existing marker (`plugin.mjs:159-163`). At listen time the
plugin writes `<cacheDir>/site-<port>.json` (`{pid, port, startedAt, base, lan}`; one file per
port, so two same-root sites never clobber each other) and removes it on close; a file left by
SIGKILL is ignored (and deleted best-effort) once its `pid` is dead, in discovery and in `status` (D9). **Discovery** reads `site-*.json` from the root's cache
directory (`<root>/node_modules/.vite-mock-site/<rootId>/`, D6; the path comes from the shared
`root-id` helper), never a port scan: health is answered only at `<base>__mock/health` and not at
`/` when a base is set (D12), so a sweep at an unknown base would miss the very sites started
under a host base (`/preview/<pid>/`, the remote case). The existing `probe(port, base = "/")`
(`src/mock-site-serve.ts:53`) is called with the file's `base`. A site without a proof file
(old marker, other root) is foreign anyway.
A busy port is **adopted** (`owned:false`, URL returned, `stop` refused "started by another
process, pid N") only when its proof file exists, the file's `pid` is alive, and the tool's
direct loopback request at the file's `base` returns this `rootId`, that `pid` and that `port`.
Anything else — old marker, other root, spoofed id — is foreign: fail closed naming the owner
(D3). Trust boundary: a process of the same OS user
can read the proof file and is not defended against; the proof stops a foreign or accidental
listener, not a deliberate same-user one.
**Reservation continuity.** The base a site was started under may come from a host
reservation that lives on the starting session's connection (Evidence). Reuse and adoption
therefore make no reservation request and do not touch `signal`. A restart of an owned site
(mismatch, heartbeat, forced re-optimize) passes the resolved base explicitly as an explicit
`base`, so no `mock-site:base-reservation` event is emitted and `signal` stays live. A reused
site or an adopted one whose base was reserved elsewhere is returned with a note ("reservation
held by the starting session, not re-verified") and `status` shows `reservation: unverified`
(trade-off T1: re-verification is not attempted here). New failure modes — stall (D4), warm
failure (D5), abort, failed forced restart (D10) — abort `signal` exactly like spawn error, crash
and readiness timeout do today. The 2 s `mock-site:base-reservation` wait applies only to a
fresh start without `base`, not to reuse, adoption or restart.

### D3. Port policy
- `port` **omitted**: first look for an adoptable site of this root among the proof files (D2; any
  port, any base, health probe 300 ms each, loopback only); else try 5299, and if foreign-busy 5300–5319 in order,
  skipping `forbiddenPorts()` (`mock-site-serve.ts:31-46`). **Cross-process start lock:** before choosing a port the tool takes
  `<cacheDir>/start.lock` with `O_EXCL` (`{pid, ts}`; stale when `pid` is dead or older than
  `maxMs`, D4), after re-running proof-file discovery. A process that finds the lock held polls for
  the winner's proof file and adopts it, failing with "start in progress, retry" if none appears
  within `maxMs`; the lock is released once the proof file is written or the start fails. Without it
  two sessions starting the same root at once would put two servers on one cache (D6). A start with an explicit
  `port` takes the same lock. When the spawn still loses a check-then-spawn race to a
  foreign process (the launcher exits with the `--strictPort` "in use" message, `:148-160`), the
  tool re-runs discovery, then tries the next candidate: it aborts the failed port's reservation
  `signal` and re-emits `mock-site:base-reservation` for the new port (today keyed by `{port}`,
  `src/mock-site-serve.ts:138-145`). The result carries
  `note: "port 5299 is held by <cmd> (pid N); using 5301"`.
- `port` **explicit**: busy ⇒ error with the owner, never fall forward. A busy explicit port
  that holds an adoptable site of this root (proof file for that port, D2) is adopted.
- Owner lookup is best-effort, read-only, fixed argv, no shell, numeric port, 1 s timeout:
  `lsof -nP -iTCP:<port> -sTCP:LISTEN -Fpc` (macOS/Linux, falls back to `ss -ltnp` when `lsof`
  is absent); on Windows `netstat -ano` parsed by the local-address column and a foreign
  address of `0.0.0.0:0`/`[::]:0`, never by the localized state text, plus `tasklist /FI "PID eq
  N" /FO CSV /NH` for the command. On failure the message says "owner unknown". The shared
  `findPortHolders` (`packages/shared/src/platform/process.ts:52,70`) is not reused: `mockup-loop`
  is published standalone and cannot import `shared` (same constraint recorded in
  `enable-remote-preview-origins-by-default` design D6), and that parser matches the English
  `LISTENING` text.
When every port in 5299-5319 is foreign-busy the tool starts nothing and returns "no free port in
5299-5319" listing each port's owner (or "owner unknown"), suggesting an explicit `port` or freeing
one; no reservation event is emitted, so no signal needs aborting.
Fall-forward happens before the base-reservation probe (the existing "port free before
probing" rule, `:134-135`), so the host reserves for the port actually used.

### D4. Staged, progress-aware readiness
Stages: `preparing` (`prepareMockSite`, `:129`), `spawned`, `listening` (TCP connect to the
port succeeds), `serving` (marker answers, today's only signal, `:165`), `warm` (D5).
The deadline is a **stall window**, not a wall: the wait ends when no progress was seen for
`stallMs` (default 30 s) or `maxMs` (default 180 s) elapsed. Progress = stage advance or new
child output. Overrides: `MOCK_SITE_READY_STALL_MS`, `MOCK_SITE_READY_MAX_MS`, tool param
`readyTimeoutMs` (stall window, clamped 5–180 s, never an error). Precedence: param > env >
defaults; the clamp applies to the resolved stall window in every case and `maxMs` is never below
it. `serve_mock_site.execute` gains
`(_id, params, signal, onUpdate, ctx)` as `serve_mockup` has (`extension.ts:274-275`); stage
changes go through `onUpdate`, and `signal` abort kills the child, releases the port and aborts
the reservation signal, which today it does not. Failure text:
`not ready: stuck in stage "<stage>" for 30 s (elapsed 74 s, load 6.2/10 cores); last output:
…`. `os.loadavg()` is all zeros on Windows, so the load figure is omitted there rather than
shown as `0`. The string asserted today ("not ready within 30s on port N") changes; the tests
that assert it are updated (tasks 3.4), and their fake-clock harness must also fake the new timers.
Risk: P95 start < 10 s (`mockup-site-environment` "Startup budget", MODIFIED to count `warm`).

### D5. Warm-up probe finds stale deps at start
Premise check: a fresh fetch carries the current optimizer hash, so a `504` there needs a cache
that is stale on disk or an optimizer re-run in flight; a hash only goes stale for pages already
open (`dep-Dm0c1Wj2.js:37396-37401`). The probe is therefore **conditional**: it runs, for every launcher, only when an
optimizer cache directory existed before the start, never on a first cold start. Only the
**forced restart** is gated on launcher support (Vite adapter: `--force`,
`node_modules/vite/dist/node/cli.js:747`, mapped next to `BASE_FLAGS`, `env.mjs:27`; only `vite`
maps a flag today, a declared launcher script has none): such a launcher still gets the probe
and, on a `504`, is not restarted and fails with the "delete this cache directory" message. Task 1.4
reproduces the failure with a corrupted cache; if it cannot be reproduced the stage is dropped
and D6 runtime recovery stays.
Probe: fetch `<base>`, its module script, and up to 8 optimized-dependency imports found in it,
matched by `/deps/` plus `?v=` whatever the prefix (Vite serves them under `/@fs/…` when the
cache dir lies outside the root; `plugin.mjs:99-100`). Classification is by status, never by
`statusText` (empty over HTTP/2, rewritten by proxies): `504` on such a request ⇒ outdated.
Recovery ladder: (1) restart the launcher once with the forced flag; (2) if still failing, fail
with the status line and the cache path. Any other `5xx` (a user-code `500`) marks the site `degraded` with the status and is **not** a restart
reason. A `504` is also not a restart reason when `health.optimizer` (D6) reports its kind as
`processing` (a real bundling error, Vite's `Optimize Deps Processing Error`, `dep-Dm0c1Wj2.js:37385-37391`):
the probe re-reads health after a `504` and only an `outdated`-kind or an unclassified-but-fresh-hash `504` takes the ladder. Budget: capped at 5 s, counted in the Startup budget.

### D6. Cache isolation and runtime recovery
`cacheDir` becomes `<root>/node_modules/.vite-mock-site/<rootId>/` (`plugin.mjs:100`), so
roots sharing a symlinked `node_modules` no longer re-bundle each other's `deps/`. One-time
cost: first start after upgrade re-optimizes; the Startup budget excludes it. Reuse (D2) and the
per-root start lock (D3, across processes) remove the other source of two servers on one cache
(same root, two ports).
Runtime: a middleware ahead of Vite's transform classifies every `504` on a `/deps/` request
server-side (hook `res.on("finish")`, where `res.statusMessage` is reliable, unlike over HTTP/2 or
a proxy) into three kinds, because Vite emits three different `504`s (`dep-Dm0c1Wj2.js:37385-37410`):
`Outdated Optimize Dep` (request carries an old `?v=`), `Optimize Deps Processing Error` (a real
bundling failure) and `Outdated Request` (server closed). Counters in `health.optimizer` are kept
per kind; `recentOutdated` is true only for a stale-hash `504` seen in the last 30 s.
A stale `?v=` is **expected** for any open tab after a legitimate re-optimize, so it never
triggers a restart by itself (two stale tabs on a healthy site would otherwise re-optimize again and
stale every other page). The **server-observed** restart trigger is narrower: an `Outdated
Optimize Dep` `504` whose `?v=` EQUALS the optimizer's current hash (`depsOptimizer.metadata.browserHash`,
`dep-Dm0c1Wj2.js:15928,16098`; the stale-hash check compares per-dependency hashes, `:16395-16398`) on the
same dependency path, on two requests at least 2 s apart. That is a real cache inconsistency that
a reload did not fix. It calls `server.restart(true)` (`node_modules/vite/dist/node/index.d.ts:3142`).
`Optimize Deps Processing Error` and `Outdated Request` mark the site `degraded` with the kind and
never restart. Task 4.3 verifies the current-hash comparison against Vite's API with a fixture and,
if the hash is not reachable from the plugin, falls back to `degraded` without a runtime restart
(start-time warm probe, D5, remains). The limiter is
module-level (kept on `globalThis` under a `Symbol.for` key because `mockSite()` is re-invoked
by the generated config on every restart, `plugin.mjs:67`): at most one forced restart per 60 s
and three per process; beyond that the site is `degraded` and `status` names the limit. No
client claim ever triggers a restart. Vite's own re-optimize already sends `full-reload`, so a
transient 504 during normal discovery heals without this ladder.

### D7. Visible load errors (boot script)
Served as a classic script from `<base>__mock/boot-guard.js` (a plugin middleware, not Vite's
transform, so it survives any module/optimizer failure) and referenced by the base-relative URL
from the generated HTML (`plugin.mjs:176-181`) ahead of the module script; never a root-absolute
URL. The same HTML entry serves `?pane=` iframes, so the guard runs in panes too and treats
only the **first load** as in scope. It acts on: `error` events from `<script type=module>` and
`<link rel=modulepreload>` elements (capture phase; not images, fonts or other resources),
`vite:preloadError`, and `error`/`unhandledrejection` raised **before the first mount**
(`#root` non-empty). After first mount nothing is reported, so a broken image or a rejected
promise in a mock never raises the panel. The empty-`#root` watchdog starts after 10 s but acts
only when the entry request has settled (fetch of the entry module reports the HTTP status);
a request still pending is a slow load, not an error.
A failed module import gives the page only an `error` event on the element, never the HTTP
status or the failing nested URL, so "outdated dependency" is decided **server-side**: on a
module/preload failure the guard fetches `<base>__mock/health` and reads
`optimizer.recentOutdated` (true when the plugin saw an outdated-dependency `504` in the last
30 s, D6); true ⇒ reload once. If the health fetch is unreadable (opaque frame: cross-origin
response without CORS) the guard reloads once as well, bounded by the URL flag; readable and
false ⇒ panel only, no reload. The panel shows the status only when obtainable (best-effort
`PerformanceObserver` `responseStatus`, availability varies by browser; `statusText` is not
relied on, D5) and otherwise says "a module failed to load". Acceptance for reload-once is a
fixture test with a corrupted `deps/_metadata.json` (task 4.6), not a browser-status assertion.
It renders a fixed panel (message, status, "copy details", "reload") built with `textContent`;
reloads once automatically for an outdated dependency, remembering that in the page
URL (`__mock_retry=1`, via `location.replace`) rather than `sessionStorage`, which throws in an
opaque frame; and reports with a best-effort **CORS-simple** `POST <base>__mock/client-error`
(`text/plain` body of JSON `{kind, message≤500, status?, retry}`, via `fetch`/`sendBeacon` in
`try/catch`), so no preflight is needed. Per tier: same-origin/origin-bound frames report and
`status` lists the error; a tier-5 opaque frame (Evidence) still shows the panel and reloads at
most once, and the report may be dropped silently (spec scenario "Opaque frame").
The plugin keeps a 20-entry ring: message redacted of absolute and `/@fs/…` paths, rate-limited
1/s **per peer key** (D12: first `X-Forwarded-For` hop when present, else the socket address)
plus a site-wide cap of 5/s, so neither one peer nor a spoofed header can evict others' entries;
entries are tagged `client-reported`), body ≤ 2 KB, stored and rendered as text only. Responses
(the guard handles none): `204` for accepted and for silently dropped (rate-limited, ring
unchanged), `413` for a body > 2 KB, `404` outside the base; never an error body. On the first successful mount the guard
sends one **mount beacon** to the same endpoint (same CORS-simple shape, `{kind:"mounted", retry}`,
same rate limits); it clears the ring instead of appending, so one healed transient error does not
keep the verdict `degraded`. A spoofed beacon can at worst hide entries (T2). The endpoint is informational: it changes no
state (restart is D6, server-observed only). Trade-off T2 records the strictness choice.

### D8. Edited / added mocks reach the page
Unconfirmed by reading (see Evidence), so the first task is a reproduction (add a mock with a
new bare import while a page is open; edit a `mock.tsx` under `openspec/changes/*/mockups/`;
both against a symlinked `node_modules`). The requirement is behavioural either way. Likely
fixes, applied only if the reproduction fails: handle `change` for `mock.tsx` like `add`
(invalidate the mocks module and `full-reload`, `plugin.mjs:150-152`); on `add` of a mock whose
imports are new, call `server.restart(false)` debounced 500 ms so `entries` (`:107`) is
recomputed. Memory entries about restarts are retired by docs only if the reproduction passes.

### D9. Status query
`serve_mock_site{status:true, port?, dir?}` (no new tool, mirroring `stop`). `status` wins over
`stop` and start parameters; `port`/`dir` only filter. For each known site (`sites`) plus any
same-root site found through the proof files (D2; an orphan of an ended session, or another
process, whose proof-file pid is alive; a file with a dead pid is ignored and deleted
best-effort, never listed): URL, root, owned/adopted, stage, uptime, `health` (probe now), warm result, optimizer
counters, `reservation: unverified` where D2 applies, last 3 page errors, and a **fresh** LAN
URL (`lanIp()`, `mock-site-serve.ts:48-51`) with `lanStale:true` when it differs from the one
handed out. Result text ends with a one-line verdict (`healthy` / `degraded: …` / `down`); a site whose
`ready` is still pending is listed with its stage and verdict `starting` and is exempt from the
`down` rule (its probe necessarily fails until it listens); `down` applies after the start failed or
the child exited.

### D10. Sleep / resume
An unref'd 5 s interval in the extension notes gaps > 20 s as a resume (a gap can also be
event-loop starvation, so a single failed 2 s probe, `mock-site-serve.ts:52-56`, is never enough).
On resume every owned site is probed: probe 1 on the heartbeat tick that detects the gap, probe 2
on the following tick (5 s later); a pass on either resets the count. One failing **two
consecutive** probes is restarted once
(same args and resolved base, D2) and the result is recorded, capped at three restarts per
site. `killChild` signals only the direct child (`:75-81`) and a declared launcher may leave a
grandchild holding the port, so the restart waits for the port to be released (up to 5 s) before
respawning; if it is not released the site is reported `down` naming the holder (D3) and the
reservation signal is aborted. The LAN address is re-resolved and `lanStale` set if it changed.
Nothing here changes bind addresses; remote tiers are the other change's concern.
Cost: one timer per extension instance, cleared on `session_shutdown`.

### D11. Default `dir`
`execute` receives `ctx` (as `serve_mockup` does) and resolves
`path.resolve(ctx.cwd ?? process.cwd(), params.dir ?? ".")`; a relative `dir` therefore follows
the session cwd too (`extension.ts:295` is the existing pattern; `mock-site-serve.ts:122`
resolves against `process.cwd()` today).

### D12. Security notes
New surface: `__mock/health`, `__mock/client-error`, `__mock/boot-guard.js`, `site-<port>.json`,
owner lookup (fixed argv, no shell, numeric port).
- Peer: the dashboard reverse proxy reaches the site from `127.0.0.1` for every remote viewer and
  sets `X-Forwarded-For` on each upstream request (`packages/server/src/live-server/live-server-proxy.ts:395,593`),
  so a socket address alone makes every remote viewer "loopback". A **loopback peer** is
  therefore: socket address loopback AND no `X-Forwarded-For` / `Forwarded` header. The tool's own
  adoption and status probes are direct and carry none. A request via the proxy gets the reduced
  document; a spoofed header only lowers privilege.
- Health: for a loopback peer the full document; for any other peer only `{mockSite, rootId,
  base, lan, optimizer counters, pageErrorCount}`, no `pid`, no `startedAt`, no error text
  (page errors routinely contain absolute `/@fs/Users/<name>/…` URLs, so they are also redacted
  on storage). `rootId` is a hash of the real path; it confirms a path guess only to someone
  who can already reach the site. `recentOutdated` (D6) is a boolean in the counters.
- Client-error: bounded and rate-limited (D7), writes only the in-memory ring, cannot trigger a
  restart (D6). A LAN host or cross-site page can spoof a ring entry and so a `degraded`
  verdict, nothing more (T2).
- Adoption trusts only a direct loopback request plus the proof file (D2).
Both endpoints are reachable by LAN clients in LAN mode like the existing `__mock/decisions`
(read-only site); they expose no source.

## Owner decisions

Accepted by the owner on 2026-12-05 (all recommendations; no "pending owner" marks remain).

- **T1 — reuse of a site whose host-reserved base may be gone: A accepted.** Reuse and adoption
  return the URL with the note "reservation held by the starting session, not re-verified";
  `status` shows `reservation: unverified`; restarts keep the resolved base explicitly (D2). No host
  API change. Follow-up (not in this change): C, the host exposes `isReserved(port)` on the event
  probe (contract change in `serve-live-previews-on-capability-origin`).
- **T2 — strictness of `POST <base>__mock/client-error`: A accepted.** Informational only: CORS-simple
  request (`text/plain` body, JSON parsed), ≤ 2 KB, rate-limited per peer, `textContent`-only; it
  cannot trigger any state change, so spoofing can at worst add or clear ring entries (D7, D12).
- **T3 — runtime restart relies on reaching the optimizer's current hash: A accepted, fall back to
  C.** Runtime restart only on a current-hash `504`; if task 4.3's fixture shows the hash is
  unreachable on supported Vite versions, the runtime restart is dropped (site `degraded` + warm
  probe at start only, D5/D6).

## Dependencies

- `enable-remote-preview-origins-by-default` (tier selection, port pool): no code dependency;
  both touch `forbiddenPorts()` and result text (its design D6) and add to the serve results,
  so land additively in either order. Interface: that change's `mockup:served` event is emitted
  by the serve tool wrapper after any ok result (its design D4), so a **reused** or **adopted**
  site's URL is announced like a fresh one; this change adds no emission of its own and the
  reservation event keeps its contract (emitted for the port actually chosen, D3; none for
  reuse, adoption or restart, D2). The default pool 18600-18699 (its D6) stays outside the
  5299–5319 fall-forward range; a guard test asserts the range never overlaps `forbiddenPorts()`.
- `migrate-budget-assertions`: test-only; coordinate on `mock-site-serve*.test.ts`.
- Merge order: either; shared files are those tests and `forbiddenPorts()`.

## Migration / rollback

Tool params additive; result `details` gains `reused`, `owned`, `stage`, `note`. No stored
state beyond `site-<port>.json` in the cache dir. Old running sites lack `health` ⇒ treated as foreign,
never adopted. The new cache dir is a sibling of the old one; old `deps/` becomes unused (safe
to delete). Rollback = revert the package; no data or protocol change.

## Risks

- `server.restart` loses the page's HMR socket; the boot script and Vite client reload.
- `lsof`/`ss`/`netstat`/`tasklist` missing: degrades to "owner unknown".
- Warm probe could mask a slow first transform as ready; bounded at 5 s, reported `warm`.
- A reused/adopted site's host reservation is not re-verified (T1).
