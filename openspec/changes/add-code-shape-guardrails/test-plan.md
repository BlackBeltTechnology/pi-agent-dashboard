# Test Plan — add-code-shape-guardrails

Stage: design   Generated: 2026-12-29

Sources: the spec deltas and design.md. No clarification gaps. No test waits on a fixed time: message delivery is
synchronous except X1, which awaits the resolver's rejection.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|---|---|---|---|---|---|---|---|
| E1 | Common rule accepts only literal loopback hosts | EP + decision table | L1 | automated | `localhost`, `LOCALHOST`, ` localhost `, `127.0.0.1`, `127.0.0.2`, `127.255.255.255`, `::1`, `[::1]`, `::ffff:127.0.0.1`; and `127.example.com`, `127.0.0.1.example.com`, `localhost.example.com`, `app.localhost`, `127.0.0.256`, `127.0.0.01`, `127.1`, `126.0.0.1`, `10.0.0.5`, `0.0.0.0`, empty | `isLoopbackHost(host)` | `true` for the first nine, `false` for the rest |
| E2 | Wider notions of local are separate and named | decision table | L1 | automated | `app.localhost`, `localhost.`, `app.localhost.`, `127.0.0.1`; and `localhost.example.com`, `notlocalhost`, `127.example.com` | `isLoopbackOrLocalhostName(host)` | `true` for the first four, `false` for the rest |
| E3 | Common rule; trust decisions unchanged | differential oracle | L1 | automated | the address forms of E1 plus `127.000.000.001`, `[::ffff:127.0.0.1]`, `::ffff:127.0.0.01`, `::ffff:7f00:1` | `isLoopbackHost` and `isLoopbackLiteral` on each | both give the same answer for every address |
| E4 | Common rule usable by the web client | dependency contract | L1 | automated | `packages/shared/src/loopback-host.ts` and every module it imports, transitively | collect the import specifiers | none starts with `node:` |
| E5 | HTTPS listener bound to a look-alike name | EP | L1 | automated | an enabled listener with host `127.example.com`; one with `127.0.0.1`; one with `::ffff:127.0.0.1` | `status(true)` | gate `bind-reachable` absent for the first, present with `ok: false` for the other two |
| E6 | Components agree on one address | EP | L1 | automated | `["127.example.com"]`, `["::ffff:127.0.0.2"]`, `["127.0.0.1", "0.0.0.0"]` | `classifyListenHosts(hosts)` | `all-interfaces`, `loopback`, `all-interfaces` |
| E7 | Components agree on one address | EP | L1 | automated | no tunnel; bind host `::ffff:127.0.0.1`, then `127.example.com` | compute the remote access indicator | tone `local`, then `network` |
| E8 | Navigation and endpoint checks accept .localhost | EP | L1 | automated | `ws://localhost.:8000`, `ws://app.localhost:8000`, `ws://127.example.com:8000`, `not a url` | `isLoopbackEndpoint(url)` of the extension | `true`, `true`, `false`, `false` |
| E9 | Navigation and endpoint checks accept .localhost | regression on normalised input | L1 | automated | `http://app.localhost/`, `http://0x7f.0.0.1/`, `http://[::1]/`, `http://[::ffff:127.0.0.1]/`, `http://127.example.com/` | classify the URL | `loopback`, `loopback`, `loopback`, `external`, `external`, as before the change |
| E10 | Desktop app refuses this computer as a remote server | decision table | L1 | automated | `0.0.0.0`, `[::]`, `app.localhost`, `localhost..`, `[::ffff:127.0.0.1]`, `[::ffff:7f00:1]`; and `10.0.0.5` | parse each as a manually entered server address | `null` for the first six; host `10.0.0.5` for the last |
| E11 | Handler extraction preserves message behaviour | characterization, one case per type | L1 | automated | one valid message for each of the 54 handled types that no existing test drives through `piGateway.onEvent` | deliver it to a wired server with recording fakes | the recorded session updates, stored events and outbound messages equal literal values captured from the unmodified handler, in the same order |
| E12 | Unknown bridge message types are inert | EP on an untrusted field | L1 | automated | types `future_type`, `constructor`, `toString`, `__proto__`, `["session_register"]`, `["context_breakdown"]`, a missing type, `null` | deliver each, then a valid `session_name_update` | nothing thrown, no type-specific update, event or outbound message for the first eight; the name update takes effect |
| E13 | Legacy dialog messages have no server effect | EP | L1 | automated | `extension_ui_request` and `extension_ui_dismiss` for a session with one subscribed browser | deliver both, then a `prompt_request` | the browser receives only the `prompt_request` |
| E14 | Work common to all messages runs first | order | L1 | automated | a session with a pending local attach | deliver a `git_info_update` | recorded calls show the replay activity mark, then the attach, then the git update |
| E15 | Handler extraction preserves message behaviour | order across a split function | L1 | automated | a `session_register` with a spawn token, a plugin owner reference and a queued initial prompt | deliver it | recorded calls are spawn link, plugin owner notification, initial prompt, in that order |
| E16 | Every declared bridge message type is accounted for | compile-time contract | L1 | automated | a handler map missing one declared type, marked `@ts-expect-error`, in a file that `npm run lint` compiles | `npm run lint` | exit 0 while the map type rejects the omission; a non-zero exit when the map type is loosened so the marker is unused |
| E17 | Function size is measured in syntax tokens | metamorphic | L1 | automated | a function source; the same with comments added; the same with all lines joined; the same with half its body wrapped in a nested function | measure each | the first three sizes are equal; the fourth is not smaller |
| E18 | Function size is ratcheted per function | BVA | L1 | automated | sizes 2,500 and 2,501 with no entry; sizes 5,000 and 5,001 with limit 5,000 | decide | pass, fail, pass, fail; each failure names file, function, limit and size |
| E19 | A substantial reduction is locked in | BVA | L1 | automated | limit 5,000 with sizes 4,500 and 4,499; limit 2,600 with size 2,500; an entry whose function is gone | decide | pass with a report, fail, fail, fail; each failure names the write mode |
| E20 | Function size is ratcheted per function | EP | L1 | automated | an anonymous default export of 2,501 tokens; two functions of 2,501 tokens with the same name in one file; the same two at 2,500 | decide | fail asking for a name, fail, pass |
| E21 | Function size is measured in syntax tokens | EP on paths | L1 | automated | files in `src/`, `src/__tests__/`, `src/test-support/`, a listed `generated` path, an unlisted `src/x/generated/`, and `a.d.ts` | select the files to measure | only the first and the unlisted one are selected |
| E22 | The function-size baseline is never loosened | decision table | L1 | automated | baseline pairs: limit raised by 1, threshold 2,500 to 2,501, excluded path added, unrelated entry added, limit lowered, entry removed | compare new with base | the first four are rejected and named; the last two pass |
| E23 | The function-size baseline is never loosened | decision table | L1 | automated | entry `a.ts#f` (5,000) removed and one added: `b.ts#f` 5,000; `b.ts#f` 5,001; `a.ts#g` 4,000; both `b.ts#f` and `c.ts#f` 5,000 | compare new with base | pass, reject, reject, reject |
| E24 | Shrinking one function does not pay for another | EP | L1 | automated | two entries of 5,000; sizes 4,600 and 5,001 | decide | fail, naming only the second |
| E25 | The function-size ratchet gates before merge | configuration contract | L1 | automated | `.pi/openspec-pipeline.json` and `.github/workflows/ci.yml` | read both | the enforcers list the check and the comparison with `{baseRef}`; the workflow has a blocking check step without a condition, and a comparison step limited to `pull_request` that fetches the base branch first |

### Performance

None. The specs set no time limit.

### Frontend-quirk

None. The change alters no view.

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|---|---|---|---|---|---|---|---|
| X1 | Grouped custom event | fault injection (abort) | L1 | automated | the group resolver rejects for a new custom type | deliver one custom event and await the rejection | the event is stored once and broadcast once, without a group |
| X2 | Missing or malformed baseline | fault injection (bad input) | L1 | automated | baseline absent; `{`; a limit of `"5000"`; a limit of `1e400`; threshold 2,501 | run the check | exit code non-zero each time and the baseline file is unchanged |
| X3 | Base revision cannot be resolved; First introduction | fault injection (missing dependency) | L1 | automated | a temporary git repository; base `no-such-ref`; then a base commit without a baseline file | run the comparison | non-zero with a message naming `no-such-ref`; then exit 0 |
| X4 | Write mode after growth | state transition | L1 | automated | a temporary repository with one function above its limit, one 20 percent below, and one moved to another file | run the write mode, then the check | the first limit is unchanged, the second lowered, the third moved; the check exits non-zero naming only the first |

---

## Coverage summary

- Requirements covered: 12/12 added requirements. The `model-selector`, `spawn-correlation` and `proposal-attachment` deltas only
  drop a file name and keep their existing tests.
- Scenarios by class: edge 25 · perf 0 · frontend 0 · error 4
- Scenarios by level: L1 29
- Scenarios by disposition: automated 29 · manual-only 0

## New infra needed

- None. E17 to E24 and X2 to X4 live in `scripts/__tests__/`, next to `knip-ratchet.test.mjs`. That folder runs in the blocking
  `npm test` as the vitest project `scripts`, although the configured L1 glob names only `packages/`.
