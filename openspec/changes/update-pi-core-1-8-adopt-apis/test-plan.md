# Test Plan — update-pi-core-1-8-adopt-apis

Stage: design   Generated: 2026-12-05

No clarification gaps: every Triple below resolves from the spec deltas, design D1–D5 and the packed pi 1.8.0 sources.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | pi-core-version-check: release-deps checker enforces pin coherence; provider-auth-server: governed pins equal the floor | EP | L1 | automated | fixture manifests with every governed pi pin `1.8.0`; variant with server dep `^1.7.0`; variant with `piCompatibility.minimum` `1.7.0` and recommended `1.8.0` | `verify-release-deps` coherence check runs (`scripts/__tests__/verify-release-deps-pi-coherence.test.mjs`) | all-`1.8.0` passes; the drifted pin fails naming `^1.7.0`; the lagging minimum fails naming `1.7.0` vs `1.8.0` |
| E2 | pi-core-version-check: a session below the floor is flagged | BVA | L1 | automated | sessions reporting `piVersion` `1.7.9`, `1.8.0`, `1.8.1`, unknown | skew evaluation (`packages/server/src/__tests__/pi-version-skew.test.ts`) | `1.7.9` warned naming `1.7.9` and `1.8.0`; `1.8.0` and `1.8.1` not warned; unknown not warned |
| E3 | pi-core-version-check: below-floor pi raises the blocking advisory | BVA | L1 | automated | running pi `1.7.0` vs `1.8.0`, floor `1.8.0` | `computeCompatibility` (`pi-version-update-handling.test.ts` X3) | `1.7.0` → `compatibility.error` naming `1.7.0` and `1.8.0`; `1.8.0` → no error, empty upgrade-hint band |
| E4 | pi-core-version-check: Node engines floor ≥ pi minimum Node | EP | L1 | automated | pi `1.8.0` row `{ major: 22, minor: 19 }` | `bundled-node-meets-pi-floor.test.ts` | bundled Node satisfies `>=22.19.0` for the `1.8.0` floor |
| E5 | pi-core-version-check: workflow pins equal the Dockerfile pin | EP | ci | automated | `docker/Dockerfile:116` and both `ci-e2e-browser.yml` `npm i -g` steps at `1.8.0` | `packages/shared/src/__tests__/e2e-browser-workflow-contract.test.ts` | all three pins equal `1.8.0`; any mismatch fails naming the file |
| E6 | mcp-client-config: protocol key offered and validated (valid partition) | EP | L1 | automated | stdio entry and HTTP entry each with `protocol` `"auto"`, `"2026-07-28"`, and absent | `validatePiEntry` | returns `null` for all six |
| E7 | mcp-client-config: protocol key offered and validated (invalid partition) | EP+BVA | L1 | automated | `protocol` `"2025-06-18"`, `""`, `"AUTO"`, `null`, `2026` | `validatePiEntry("srv", entry)` | each returns exactly `server "srv": protocol must be "auto" or "2026-07-28"` |
| E8 | mcp-client-config: cimd registration rules mirrored | decision-table | L1 | automated | HTTP `oauth`: `clientRegistration` ∈ {`auto`, `dcr`, `cimd`, `bogus`} × {none, `clientId`, `clientName`} × `callbackUrl` ∈ {none, `http://127.0.0.1:8080/callback`, `http://[::1]:8080/callback`, `http://localhost:8080/other`} (reachable combos) | `validatePiEntry` | `auto`/`dcr` valid in every combo; `bogus` → `…must be "auto", "dcr", or "cimd"`; `cimd`+`clientId`/`clientName` → combine error; `cimd` with `[::1]` or `/other` → callback error; `cimd` with none or `127.0.0.1/callback` → valid; each message prefixed `server "srv": ` and byte-equal to pi's |
| E9 | mcp-client-config: first error follows pi's order | decision-table | L1 | automated | pairs: (`exposure:"bogus"`, `enabled:"yes"`); (`protocol:"x"`, `url:"ftp://h"`); (`headers:1`, `exposure:"bogus"`); (`exposure:"bogus"`, `auth:{}`) | `validatePiEntry` | reports `enabled must be a boolean`; `protocol must be …`; `headers must map names to strings`; `exposure must be one of …` respectively |
| E10 | mcp-client-config: unprefixed messages keep pi's wording | EP | L1 | automated | name `"a b"`; raw entry `"x"`; entry with neither `command` nor `url` | `validatePiEntry` | `invalid server name "a b" (use letters, digits, "_" and "-")`; `server "srv" must be an object`; `server "srv" needs either "command" (stdio) or "url" (streamable HTTP)` |
| E11 | mcp-client-config: schema drift from pi fails CI (pass + key drift) | EP | L1 | automated | installed pi 1.8.0 `schemas/mcp.schema.json`; an in-memory copy of it with an extra stdio key `foo` | parity test (`packages/server/src/__tests__/pi-mcp-schema-parity.test.ts`) | real schema: stdio ∪ HTTP keys == `ServerEntry` keys, override branch == `ProjectOverride` keys, `McpOAuth` == `OAuthConfig` keys; mutated copy: assertion fails naming `foo` |
| E12 | mcp-client-config: enum values in parity | EP | L1 | automated | pi `protocol` `anyOf`/`const` values and `clientRegistration` values; dashboard enums | parity test | equal sets `{auto, 2026-07-28}` and `{auto, dcr, cimd}`; a copy dropping `2026-07-28` fails naming it |
| E13 | mcp-client-config: protocol key offered (editor) | EP | L1 | automated | published dashboard schema | `fieldsOf` + `visibleUnderTransport` (`packages/mcp-client-plugin/src/client/__tests__/schema.test.ts`) | `protocol` field is a select with options `auto`, `2026-07-28` and is visible under both `command` and `url` tabs; `oauth.clientRegistration` is a select with `auto`, `dcr`, `cimd` |
| E14 | mcp-client-config: write validated against the server-entry definition | EP | L1 | automated | `PUT /servers/srv` body `{ url: "https://h/mcp", protocol: "bogus" }`; body with `protocol: "2026-07-28"` | route handler (`packages/mcp-client-plugin/src/server/__tests__/routes.test.ts`) | `bogus` refused with the existing validation-error response naming `protocol`, file unchanged; `2026-07-28` accepted and written verbatim |
| E15 | agent-path-confinement: a resumed transcript's own folder stays readable | decision-table | L1 | automated | `getSessionDir()` = `<root>/--w-repo--`; `getSessionFile()` = `<root>/--w-old--/x.jsonl` | agent `read` of `<root>/--w-old--/x.jsonl`, of `<root>/--w-repo--/y.jsonl`, and of `<root>/--w-third--/z.jsonl` (`packages/extension/src/path-gate/__tests__/decide-carveout.test.ts`) | first two run without a prompt; the third is asked, marked sensitive, `Allow once`/`Deny` only |
| E16 | agent-path-confinement: carve-out with no transcript | EP | L1 | automated | `getSessionFile()` undefined; `getSessionDir()` `""` (pi 1.8 non-persisting session) | roots build + read of `<root>/--w-repo--/a.jsonl` | no throw; no own-session carve-out; the read is asked as another session's transcript |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | design D5: roots rebuilt once the lazily created session dir exists | state-transition | L1 | automated | sessions root reached through a symlinked ancestor; `getSessionDir()` points at a not-yet-created folder | roots read (lexical path) → `mkdir` of the folder → roots read again (`packages/extension/src/path-gate/__tests__/grant-cache-roots.test.ts`) | first read's read-write root is the lexical path; second read's is the real path; a third read with no change returns the cached object (same identity) |
| F2 | pi-core-version-check: floor smoke | state-convergence | L3 | automated | docker harness with pi `1.8.0` installed (`tests/e2e/pi-1-8-floor-smoke.spec.ts`, `FLOOR = "1.8.0"`) | a session starts and connects | session card shows no below-floor warning; `/api/health` compatibility has no error |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | design D3: parity test needs pi ≥ 1.8.0 | fault-injection (abort) | L1 | automated | the schema locator is pointed at a temp tree with no `schemas/mcp.schema.json` | parity test locator runs | the test fails with a message containing `pi ≥ 1.8.0 required` |
| X2 | design D4: the replica never throws | fault-injection (abort) | L1 | automated | glob `{a,b,c,d,e,f,g,h,i,j}` ×6 followed by `*` (minimatch 11.0.9 throws `pattern is too long`) | `matchesPattern({provider:"anthropic",id:"x"}, p)` and `modelInScope` with `[p, "*sonnet*"]` (`packages/shared/src/__tests__/enabled-models-match.test.ts`) | `matchesPattern` returns `false` without throwing; `modelInScope` for `anthropic/claude-sonnet-4` returns `true` via the second entry |
| X3 | design D4: normal globs unaffected | EP | L1 | automated | patterns `*sonnet*`, `anthropic/*`, `openai/*` | `matchesPattern` for `anthropic/claude-sonnet-4` | `true`, `true`, `false` |
| X4 | design D5: nano-banana defaults survive the OpenRouter catalog move | fault-injection (dependency drift) | L1 | automated | installed pi-ai `dist/providers/data/openrouter.json` | read `openrouter-images` ∪ `openrouter-chat-images` ids (`packages/nano-banana/src/__tests__/pi-backend.test.ts`) | both `google/gemini-2.5-flash-image` and `google/gemini-3.1-flash-lite-image` present |
| X5 | pi-agent-settings-editor parity + `<docs>` canary unaffected by the bump | regression | L1 | automated | installed pi 1.8.0 `docs/settings.md` and `dist/core/system-prompt.js` | `packages/server/src/__tests__/pi-settings-schema-parity.test.ts`, `packages/extension/src/__tests__/claude-compat-pi-docs-canary.test.ts` | both pass unchanged |
| X6 | pi-core-version-check: clean install at the floor | process smoke | L2 | automated | `qa/tests/01-install.sh` with `PI_FLOOR="1.8.0"` | VM clean install | installed pi reports `1.8.0`; the script exits 0 |
| M1 | pi-api-feature-detection: pi 1.8.0 record (ADDED) and 1.4–1.5 record (MODIFIED) | review | — | manual-only | archived change | reviewer reads the record against the shipped code | [judgment: each listed item is classified with a reason that still holds after implementation — no automatable observable] |

---

## Coverage summary

- Requirements covered: 7/7 (pi-core-version-check ×3 → E1–E5, F2, X6; provider-auth-server → E1; mcp-client-config schema → E6–E14, X1; agent-path-confinement → E15, E16, F1; pi-api-feature-detection ×2 → M1; design D4/D5 → X2–X5)
- Scenarios by class: edge 16 · perf 0 · frontend 2 · error 7 (incl. manual M1)
- Scenarios by level: L1 21 · L2 1 · L3 1 · ci 1 · — 1
- Scenarios by disposition: automated 24 · manual-only 1

## New infra needed

- none (the parity test's locator needs an injectable root for X1; that is a test seam, not a harness)
