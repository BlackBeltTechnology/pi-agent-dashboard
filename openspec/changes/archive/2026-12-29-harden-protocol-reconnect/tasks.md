# Tasks

## 1. Bridge

- [x] 1.1 Failing tests: covered rows, kept frames, later register, other session (`connection-replay-coverage.test.ts`); suspend/resume (`watchdog.test.ts`)
- [x] 1.2 `replay-coverage.ts` + `ConnectionManager.discardReplayedRows`, wired in `onReconnect`
- [x] 1.3 Watchdog discounts time the process was not running

## 2. Server

- [x] 2.1 Failing tests: `pi-gateway-handler-errors.test.ts`
- [x] 2.2 Separate parsing from handling; rate-limited handler error line

## 3. Browser

- [x] 3.1 Failing tests: action expiry, subscription survival, handler isolation, superseded connect
- [x] 3.2 Expire every non-`observe` outbox entry; toast for a dropped action (en, hu, zh-CN)
- [x] 3.3 Isolate message handlers; generation guard on asynchronous connect work

## 4. Land

- [x] 4.1 Type check, build and repo gates pass; full suite passes except `pytest-quick-tier` (needs `librosa`, fails on the base too) and load-dependent tests that pass alone
- [x] 4.2 AGENTS rows and changelog updated
- [x] 4.3 `docs/architecture.md` updated (DocScribe)
