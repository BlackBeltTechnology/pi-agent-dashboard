# Test Plan — migrate-pi-veo-model

Stage: design   Generated: 2026-12-27

All automated rows run without a key and without network access. "Server" means a fake `fetch`; for a broken download it returns a stream that fails half way. `sleep`, `now` and the time limits are injected, so no row waits for real time.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | render: model alias, retired names, other ids | decision table | L1 | automated | model unset, `standard`, `STANDARD`; `fast`, `FAST`, `veo3.1`, `veo-3.1-generate-preview`, `models/veo-3.1-fast-generate-preview`; `gemini-omni-2-flash` | `planRender` | first three: `gemini-omni-1.2-flash`; next five: an error that contains `standard` and `--resolution 360p`; last: unchanged |
| E2 | render: clip length | BVA | L1 | automated | `film.json`; planned length 1, 2.1, 3, 7.4, 15, 15.1, 300 | `planRender` | lengths 3, 3, 3, 8, 15, 15, 15; a warning with shot name and planned length only for 15.1 and 300 |
| E3 | render: clip length, planned length unknown | decision table | L1 | automated | (a) `shot_01.json` with 4 but no `film.json`; (b) `film.json` is not JSON; (c) sidecar invalid; (d) sidecar missing; (e) option 5, planned 6; (f) option 6, planned 6; (g) option 5, sidecar invalid | `planRender` | lengths 8, 8, 8, 8, 5, 6, 5; a warning that names the shot for b, c, d, e; none for a, f, g |
| E4 | cli: malformed duration | BVA | L1 | automated | `--duration` 3, 15; 2, 16, 5.5, `abc`, no value, followed by `--force` | `pi-veo plan` | first two: exit 0 and that length in the shot line; others: exit 1 and stderr names `--duration` and 3 to 15 |
| E5 | cli: malformed poll | BVA | L1 | automated | `--poll` 1, 60; 0, 61, `abc`, no value | `pi-veo plan` | first two: exit 0; others: exit 1 and stderr names `--poll` |
| E6 | cli: wrong render options | decision table | L1 | automated | `--enhance-prompt`, `--durations 5`, `--model fast`, each with `plan` and with `render`; no key set | `pi-veo` runs | exit 1; stderr names the removed flag, `--duration`, or the model hint; no message about a missing key |
| E7 | cli: render plan and dry run | EP | L1 | automated | three shots planned with 4, 5 and 6 s; the clip of the first exists; without and with `--force` | `pi-veo plan` | each shot line has its length; total 11 s without and 15 s with `--force`; "no API calls made" |
| E8 | render: prompt text | decision table | L1 | automated | negative prompt yes/no; first frame yes, no, missing on disk; references yes, no, missing on disk | `buildRequest` | the literal texts from design D6 in that order; no "starting frame" without a first-frame image; no "references" without a reference image |
| E9 | render: images, seed, resolution | EP | L1 | automated | first frame `.jpg`, four references with the second missing on disk; seed 1000 with and without `noSeed`; resolution flag set and unset | `buildRequest` | parts: first frame `image/jpeg`, references 1 and 3, then one text; seed 1000 or no seed field; flag value or shot value |
| E10 | render: base fields; key only to Google, environment variables | EP | L1 | automated | real SDK 3.x; `GOOGLE_GENAI_USE_VERTEXAI=true`, `GOOGLE_GENAI_USE_ENTERPRISE=true`, `GOOGLE_GEMINI_BASE_URL` and `GOOGLE_GENAI_API_VERSION` set | client `create` | exactly one `POST https://generativelanguage.googleapis.com/v1beta/interactions` with the key header; the body equals a literal JSON with `delivery: "uri"` and `duration: "8s"` |
| E11 | render: clip created, wait, download, log, URI in the response | state transition | L1 | automated | real SDK; the answer's URI has another host and `files/abc-12`; file states `PROCESSING`, `PROCESSING`, `ACTIVE` | `renderShots` for one shot | one `POST`; two sleeps of 5000 ms; no request to the other host; mp4 has the served bytes; no `.part` file; id and file name are printed before the first file check; log has `created`, then `ok`, both with id, file and length |
| E12 | render: poll interval | EP | L1 | automated | `poll` 7; one `PROCESSING` | `renderShots` | one sleep of 7000 ms |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | render: service is busy, other HTTP error | decision table | L1 | automated | server always answers 429 or 503 with `retry-after-ms: 1`; 429 once, then success; always 400, 401, 403, 404, 408, 409, 500, 504 | `renderShots` with the real SDK, no references | 5 `POST`s and an error; 2 `POST`s and `ok`; 1 `POST` each and an error with the server's message; no error says "billed" |
| X2 | render: rejected with reference images | fault injection | L1 | automated | 400 to the first request; then success, or 400 again | `renderShots` with first frame and references | exactly 2 `POST`s; the second has the first frame, no reference image and no "references" in the text; result `ok`, or `error` |
| X3 | render: no answer | fault injection (delay, abort) | L1 | automated | `fetch` rejects with a connection error; or never answers until its signal aborts (limit injected as 20 ms) | `renderShots` with the real SDK and references | 1 `POST`; error says the clip may have been billed |
| X4 | render: continuation fails | fault injection | L1 | automated | first answer `requires_continuation` with a token; the follow-up gets 400 | `renderShots` with the real SDK and references | 2 `POST`s, the second carries the token; no third; the error has the interaction id and says the clip may have been billed |
| X5 | render: operation error | decision table | L1 | automated | status `failed` with an error message, `incomplete` with a text; file state `FAILED` | `renderShots` for two shots | each: status and message are in the error and the log; no download; the second shot is still submitted |
| X6 | render: temporary error while waiting or downloading | fault injection (abort) | L1 | automated | file check: 503, connection error, then `ACTIVE`; download: broken after half the bytes, then complete | `renderShots`, two shots, `parallel` 2 | one `POST` per shot; both `ok`; the mp4 has all bytes; no `.part` file is left |
| X7 | render: file never becomes available, paid clip cannot be saved, run stopped early | BVA with injected clock | L1 | automated | file always `PROCESSING`; `now` moves on with each sleep of 60 s | `renderShots` for three shots, in sequence | the last file check is at 600 s or earlier; one `POST` in total; the error has id, file name, the `curl` command with `$GEMINI_API_KEY` and without `-L`, and the note about paying again; shots 2 and 3 are named as not started |
| X8 | render: paid clip cannot be saved, missing video | fault injection | L1 | automated | (a) the target path is a directory; (b) the answer is `completed` without a video; (c) download answers 403 | `renderShots` for three shots with `parallel` 2; shot 2 succeeds and is released only after shot 1 has failed | shot 1 `error`; shot 2 `ok`; shot 3 is not submitted and is named; a and c show the fetch command |
| X9 | render: incomplete download | fault injection | L1 | automated | an old clip exists; the download always breaks; `force` | `renderShots` | the old clip has its old bytes |
| X10 | render: redirected request and download | decision table | L1 | automated | file check gets 302; download gets 302 to `https://files.example/x`; download gets 302 to `http://files.example/x` | client calls; `create` with success | `create` is sent with `redirect: "error"`; the file check is an error and no other host is called; the second is saved and its request to `files.example` has no key header; the third is an error and `files.example` is not called |
| X11 | render: connection hangs | fault injection (delay) | L1 | automated | the first file check and the first download never answer until their signals abort (limits injected as 20 ms) | `renderShots` | both are repeated; result `ok`; one `POST` |
| X12 | render: output and log without the key | EP | L1 | automated | key `SECRET-KEY-123`; one success, one 403, one clip that cannot be saved | `renderShots` | neither the printed lines nor `render_log.jsonl` contain `SECRET-KEY-123` |

### Live service

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | design "Not yet verified": old and new model | exploratory | — | manual-only | the owner's key, after the owner agrees | free model lookup for the two Veo ids and `gemini-omni-1.2-flash` on `v1beta` | Veo ids are not found; the new model is found |
| M2 | design "Not yet verified": request, seed, download, first frame, single shot | exploratory | — | manual-only | one paid clip: 3 s, 360p, with first frame and seed | `pi-veo render`, or a script before it exists | the request is accepted; the download works; the owner sees one shot that starts with the sketch |
| M3 | render: reference images and `--chain` on the real service | exploratory | — | manual-only | at most two more paid clips of 3 s | `pi-veo render --with-reference --chain` on two shots | the second clip starts with the last frame of the first; the reference is not shown as a picture |

## Coverage summary

- Requirements covered: 11/11 changed requirements. "Subcommand dispatch" changes only in wording and keeps its existing tests.
- Scenarios by class: edge 12 · perf 0 · frontend 0 · error 12 · live 3
- Scenarios by level: L1 24 · L2 0 · L3 0
- Scenarios by disposition: automated 24 · manual-only 3

## New infra needed

- None. No performance row: rendering time depends on Google, and the change adds no heavy local work.
