## Why

`pi-veo render` cannot work as it is today, for two reasons:

- **The models are gone.** Google's video page says that Veo 3.1 Preview in the Gemini API "was shut down on October 22, 2026". It names all three models, including `veo-3.1-generate-preview` and `veo-3.1-fast-generate-preview`, the only two in `MODEL_ALIASES` (`packages/video-production/src/shots.ts:14-19`). The replacement is `gemini-omni-1.2-flash`. Not yet confirmed by a live call: that needs the owner's API key.
- **The SDK call is gone.** We call `models.generateVideos` from `@google/genai` 1.52.0. Since 3.0.0 this method throws for Gemini API keys before it sends a request. A version bump alone would break rendering for certain.

The owner split this from `upgrade-ai-sdks` (2026-12-27).

## What Changes

- Bump `@google/genai` to `^3.12.0` in `packages/video-production`.
- Render with `interactions.create` and `gemini-omni-1.2-flash`: send one request per shot, wait until the video file is ready, then download it.
- **Bill each shot at most once per run.** By default the new SDK repeats a request up to 4 times, even after a lost connection, when the first one may already be billed. We repeat a request only after an HTTP error, which Google does not bill.
- **BREAKING** `--model`: only `standard` still works as a short name. `fast`, `veo3.1`, `veo-3.1` and all full Veo ids stop with a hint before any request.
- **BREAKING** `--enhance-prompt` stops with an error. The new model has no such option.
- New flag `--duration 3-15`. Without it, a shot uses its planned length from `shots/shot_NN.json`, or 8 seconds when there is none.
- New lower resolution `--resolution 360p` for cheap drafts. It replaces `--model fast`.
- Negative prompts move into the prompt text, because the new model has no separate field for them.
- Each prompt now asks for one continuous shot. Without that, the new model likes to cut between several shots inside a clip.
- `pi-veo plan` shows the length of each clip and the total number of seconds, because Google bills per second. It warns when a clip will be shorter than planned.
- `--poll` accepts only whole seconds from 1 to 60. It now sets how often we check whether the finished file is ready.
- Add tests that run the real SDK against a fake server. Today's tests replace the whole client, so they would not notice that the call throws.
- Update the README, the skills `veo-generator` and `veo-showreel-production-kit`, and the end-user docs.

The command name `pi-veo`, the skill names and the "Full Veo prompt" heading in shot files stay. Existing projects and scripts depend on them.

Rejected by the owner: rendering through Google's enterprise platform (needs a Google Cloud project), and retiring `pi-veo render`.

Mockup: skipped, because this changes a command-line tool and has no user interface.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `video-production-render`: request format, model names, clip length, waiting, retries, download and log.
- `video-production-cli`: the new `--duration` flag, the removed option and model names, and the plan output.

## Impact

- Packages: `packages/video-production` (`src/render.ts`, `src/shots.ts`, `src/bin/veo.ts`, tests, `package.json`, README, two skills, three `AGENTS.md` files), the description in `packages/shared/src/recommended-extensions.ts`, `pnpm-lock.yaml`.
- Users: the same Gemini API key, but its project needs billing, because the new model has no free tier.
- Cost, from Google's price list in December 2026: about $0.02 per second at 360p, $0.07 at 720p, $0.10 at 1080p, $0.21 at 4K. An 8-second clip at 1080p costs about $0.83.
- Privacy: Google stores each request and its result, by default for 55 days on the paid tier. The way we fetch videos requires this. The README will say so.
- Code that imports `render.js` directly: the type of the injectable client changes.
- Users who send Gemini traffic through a proxy with `GOOGLE_GEMINI_BASE_URL`: rendering now ignores this variable, so that the key goes only to Google.
- Not affected: `pi-veo export`, `storyboard`, `mux` and `parse`.
- Related: `upgrade-ai-sdks` and `bump-runtime-security-advisories` also regenerate `pnpm-lock.yaml`.
- Docs: packages/docs-site/src/content/docs/tools/bundled-tools.mdx
- Docs: catalog

## Discipline Skills

- `security-hardening`: the renderer handles the user's API key and downloads a file named by the server's response.
- `observability-instrumentation`: a paid external call that needs clear errors and a log that helps to recover a clip.
- `stable-tests`: the new tests cover waiting and retries.
- `doubt-driven-review`: the change breaks options of a published command.
- `review-code`: before commit.
