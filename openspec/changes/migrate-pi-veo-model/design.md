## Context

`pi-veo render` turns each `shots/shot_NN.md` file into one mp4. `render.ts:53-65` wraps the SDK in a small client with three calls: generate, poll and download. Tests inject their own client (`render.ts:153`).

### Evidence

Checked on 2026-12-27 against Google's docs and `@google/genai` 3.12.0 (the latest version on npm). SDK behaviour was measured with a fake `fetch`, so no API call was made.

| Fact | Source |
|---|---|
| Veo 3.1 Preview was shut down on 2026-10-22; the replacement is `gemini-omni-1.2-flash` | aistudio.google.com/docs/video, /docs/deprecations |
| `models.generateVideos` throws after 0 requests | measured |
| The Interactions API is available in `v1` and `v1beta`. The SDK defaults to `v1`; all of Google's REST examples for video, and the file addresses in the answers, use `v1beta` | /docs/api-versions, /docs/omni, measured |
| Clips are 3 to 15 whole seconds, 10 by default; 16:9 or 9:16; 360p, 720p, 1080p or 4k | /docs/omni |
| Negative prompts, temperature and system instructions are not supported. `seed` is not mentioned | /docs/omni, "Limitations" |
| Up to 6 reference images. The prompt says in plain words what each image is for; the old `<FIRST_FRAME>` tags must not be used | /docs/omni, Google's `gemini-omni-flash-api` skill |
| With `delivery: "uri"`, the answer names a file; we poll `files.get` until it is `ACTIVE`, then download it. Advised above 4 MB. Needs `store: true`, the default | /docs/omni |
| Fetching a finished interaction later returns the video inline, not as a URI | /docs/omni |
| **`interactions.create` is repeated up to 4 times** on 408, 409, 429, 5xx and connection errors: 5 requests in total | measured |
| The SDK's retry options can limit this to chosen status codes and turn it off for connection errors | measured |
| HTTP 4xx and 5xx answers are not billed. Nothing is said about lost connections | ai.google.dev/gemini-api/docs/billing, "Am I charged for failed, blocked, or canceled requests?" |
| If an answer stops at the token limit (`requires_continuation`), the SDK sends a follow-up request that continues the same clip. If that fails, it throws `ContinuationInterruptedError` with the interaction id | SDK type docs and source |
| By default the model makes "a video with a few different shots"; a single scene must be asked for | /docs/omni, "Single scene" |
| `interactions.create` has no client timeout; the SDK source says the server stops after 10 minutes | measured, `dist/node/index.mjs` |
| `files.get` is not repeated after a 503 | measured |
| `files.download` cannot be caught when the connection breaks in the middle: the process dies with an uncaught error. | measured against a local server; source `NodeDownloader` |
| Every SDK request sends the key along on a redirect to another host. `redirect: "error"` prevents this for `interactions.create` | measured against a local server |
| Files are deleted after 48 hours | /docs/files |
| With `GOOGLE_GENAI_USE_VERTEXAI=true`, the request and the key go to `aiplatform.googleapis.com`, unless the client gets `enterprise: false` | measured |
| `GOOGLE_GEMINI_BASE_URL` redirects the request and the key too, unless `httpOptions.baseUrl` is set | measured |
| A status of `failed` or `incomplete` is returned as a normal answer, not thrown | measured |

### Not yet verified (needs a live call)

The owner approved one paid clip for planning, but no key was available, so nothing was sent. Task 1.3 does it. Each open point has a small, prepared answer:

| Question | If the answer is bad |
|---|---|
| Are the old models gone for a normal key? | Nothing changes: the SDK call is gone anyway. |
| Does `v1beta` serve the new model? | Use `v1`. |
| Is `seed` accepted? | Stop sending it, remove it from the plan output, and correct the spec delta. |
| Does "Single continuous shot, no scene cuts." give one shot? | Change the wording, using Google's other examples. |
| Does the download redirect to another host, and does it work there without the key? | Stop before the release and correct D5 and the spec delta. |
| Does the image plus "Use this image as the starting frame." give a clip that starts with it? | Add `video_config.task: "image_to_video"`, which Google documents as the fallback. |

## Goals / Non-Goals

**Goals**
- `pi-veo render` works again with an API key.
- One run never pays twice for the same shot.
- A paid clip can still be fetched when the download fails.

**Non-Goals**
- Other providers: `pi-veo export` already covers them.
- New model features: last-frame images, extending or editing clips, reference videos.
- Renaming `pi-veo`, the skills or the headings in shot files.
- Showing prices in the tool: they change, and Google's page is the source.

## Decisions

### D1: One blocking request with `delivery: "uri"`

`interactions.create` answers when the clip is finished. We take the file name from the answer, poll the file, and download it.

- Rejected: `background: true` with polling. It survives a lost connection, but the later answer holds the whole video as text inside JSON, which Google advises against above 4 MB. Google's own script uses the blocking call.
- Rejected: inline delivery, for the same size reason.

### D2: The injectable client gets three calls that match the new flow

- `create(request)` returns the interaction id and the file name. Otherwise it returns an error with a message and, when known, the HTTP status and the interaction id. D3 and D4 need them.
- `fileState(name)` returns the state of the file.
- `download(name, dest)` saves it.

The request uses the SDK's own types, without today's `as never` casts, so the type check notices the next breaking change. The type is exported, so this breaks code that injects its own client. The package is at 0.x, and nothing in this repository does it outside the tests.

### D3: Repeat a paid request only when it was certainly not billed

Google does not bill requests that end in an HTTP error. A request without any answer may be billed.

- HTTP 429 and 503: the SDK repeats the request up to 4 times with a growing delay.
- HTTP 400 with reference images: we send it once more without them, as today, and build the text again so that it no longer mentions them.
- Any other HTTP error is final. Repeating would be free, but would not help, or would wait up to 10 minutes each time.
- A lost connection or a timeout is final, and the error says that the clip may have been billed.
- The request times out after 15 minutes. Google's script advises 900 seconds for long 4K clips, and without a limit a dead connection would hang for ever.
- `automatic_continuation` stays on. A follow-up request continues the same clip and is not a second clip; without it, a long clip that is already paid would be lost. If a follow-up fails, the shot is an error with the interaction id. We never treat its inner cause as a plain HTTP error, because that could start a second clip.

Today's code repeats without references after *any* error. With a blocking request that could pay twice.

### D4: A paid clip must stay reachable

- As soon as `create` answers, the interaction id and the file name go to the screen and into `render_log.jsonl`. They survive Ctrl-C and crashes.
- File checks and downloads cost nothing. Connection errors, timeouts, 429 and 5xx are repeated at the poll interval. No new attempt starts later than 10 minutes after the `create` answer.
- If the clip still cannot be saved, for any reason including a full disk, the error shows this command, says that `GEMINI_API_KEY` must be set in the shell, that Google deletes the file after 48 hours, and that running `render` again pays for a new clip:
  `curl -f -w "HTTP %{http_code}\n" -H "x-goog-api-key: $GEMINI_API_KEY" -o shot_01.mp4 "https://generativelanguage.googleapis.com/v1beta/files/<id>:download?alt=media"`
  It has no `-L`, because `curl` would send the key along on a redirect. The text says that the command must print `HTTP 200`; with anything else the saved file is not the clip.
- In that case, and when a finished answer names no file, no further shots start in this run. The same problem would otherwise cost one paid clip per shot.
- Each file check may take 30 seconds and each download 15 minutes, so a dead connection cannot block a run for ever.
- The clock (`now`), `sleep` and all time limits, including the one for `create`, can be injected, so tests do not wait.
- The download goes to `<shot>.mp4.part` and is renamed when complete. Otherwise a broken file would count as "already rendered" in the next run.
- The default interval goes from 12 to 5 seconds, because we now wait for file processing and no longer for rendering. The upper limit of 60 seconds keeps several checks inside the 10 minutes.
- Rejected: a command that fetches old clips by itself. The printed command is enough for a rare case.

### D5: The key goes only to Google

- The SDK sends only `create`. The client gets `enterprise: false`, `apiVersion: "v1beta"` and a fixed `httpOptions.baseUrl`, so environment variables cannot redirect it. The request uses `redirect: "error"`.
- File checks and downloads use `fetch` and Node's stream `pipeline` through one small helper, because the SDK's download can crash the process and lose other paid clips.
- We take only `files/<id>` from the returned URI and build the address ourselves.
- The helper does not follow redirects by itself. File checks treat a redirect as an error. For a download, the next request goes to an HTTPS address and does not carry the key.
- Accepted: with `GOOGLE_GENAI_DEBUG=true` the SDK prints all request headers, including the key. The user must turn this on, and the SDK gives us no switch. The skill will warn about it.

### D6: Prompt text

Parts, in this order, separated by an empty line:

1. the shot's prompt, unchanged
2. `Single continuous shot, no scene cuts.` A shot file always describes one camera cut, and `--chain` depends on it.
3. `Negative constraints (avoid all of these): <negative prompt>`, when there is one. This wording fits both "no logos" and "logos".
4. what the images are for:
   - first frame only: `Use this image as the starting frame.`
   - first frame and references: `Use the first image as the starting frame. Use the other images only as visual references.`
   - references only: `Use the images only as visual references, not as frames.`

Images come before the text, the first frame first.

### D7: Model names (owner decision 2026-12-27)

`standard` in any letter case, or no `--model`, means `gemini-omni-1.2-flash`. `fast` and every name that starts with `veo` (also after `models/`) stop with a hint: leave out `--model` or use `standard`, and use `--resolution 360p` for cheap drafts. The check runs in `planRender`, so `plan` reports it too. Any other id is passed on unchanged, so a later model needs no release.

### D8: Clip length (owner decision 2026-12-27)

Order: `--duration`, then `durationSec` from the shot's JSON file, then 8 seconds. JSON files count only when `loadSidecars` accepts them, which needs a `film.json` in the package. Packages without `film.json` behave as before.

- Planned lengths are rounded **up** to whole seconds: the edit can cut a clip that is too long, but not one that is too short. Values below 3 become 3, values above 15 become 15.
- The plan warns when a clip will be shorter than its planned length. It also warns when the package has a `film.json`, but no planned length could be read for a shot and `--duration` is not set.
- The total in the plan counts only clips that will be rendered, so not the existing ones unless `--force` is set.
- `render --durations` (the option of `export`) stops with an error that names `--duration`. Otherwise the typo would be ignored and the wrong length billed.
- `--duration` accepts only whole numbers from 3 to 15. The flag without a value is an error too.

### D9: `--enhance-prompt` is an error (owner decision 2026-12-27)

The CLI accepts unknown flags silently, so it needs an explicit check. The `enhance_prompt` line in shot files is still parsed, because `pi-veo parse --json` reports it.

## Seams under test

- **SDK client**: `createGenAIClient` with the real SDK and a fake `fetch`. Shows the exact requests, the number of paid requests, and the download. Misses what Google's server really accepts.
- **Render loop**: `renderShots` with an injected client, `sleep` and `now`. Shows results, log lines and files.
- **Plan and request**: `planRender` and `buildRequest`. Show the model, the lengths and the prompt text.
- **Command line**: the `pi-veo` process. Shows output and exit codes.
- **Live service**: at most 3 paid clips, each only after the owner agrees.

## Risks / Trade-offs

- [`--chain` with a planned length like 5.4 s] → the clip has 6 s, and the next shot starts from the frame at 6 s while the edit cuts at 5.4 s. Today the gap is larger, because every clip has 8 s. Whole-second lengths avoid it; the production kit will say so.
- [A connection is lost while Google renders] → that clip may be paid and lost. The error says so. Repeating it automatically would cost more.
- [Reference images and first frames now depend on wording] → the live clips check the first frame. Google documents a stricter setting as a fallback.
- [A new SDK version changes the retry settings] → the test that counts requests fails.
- [Google's price or limits change] → prices appear only with a date and a link.
- [Scripts use `--model fast`] → they stop with a hint and cost nothing. They already fail today.

## Migration Plan

- No data or config migration. Shot files, sidecars, `.env` files and rendered clips stay valid. `render_log.jsonl` gets new fields and one extra line per shot, with status `created`.
- The live check (task 1.3) and one real `pi-veo render` come before the release. If no key is available, the owner decides. The cost of a surprise is limited: a paid clip that cannot be saved stops the run.
- The `Purpose` texts of the two main specs still describe Veo 3.1. A delta cannot change them, so a task edits them.
- Rollback: revert the commit and run `pnpm install`. This brings back the old state, in which rendering fails.
- Paid test clips: at most 3, 3 seconds each at 360p or 720p, under $1 in total (owner decision 2026-12-27).

## Findings outside this change

With `--chain`, a failed shot leaves `prevVideo` unchanged (`render.ts`, sequential loop). The next seamless shot then starts from the last frame of an older clip. This exists today and is not fixed here.

## Open Questions

Only the live-call questions listed above.
