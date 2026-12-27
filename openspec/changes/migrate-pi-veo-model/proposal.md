## Why

`pi-veo render` depends on two things that Google has moved away from:

- **The models.** Google's video and deprecations pages list `veo-3.1-generate-preview` and `veo-3.1-fast-generate-preview` as shut down on 2026-10-22. They are the only models in `MODEL_ALIASES` (`packages/video-production/src/shots.ts:14-19`). This is **not confirmed by a live call**, which needs the owner's API key. If it is right, rendering already fails today.
- **The SDK call.** We use `@google/genai` 1.x; the latest is 3.12.0. Since 3.0.0, `generateVideos` throws for Gemini API keys before it sends a request. A version bump alone would therefore break rendering for certain.

The owner split this from `upgrade-ai-sdks` (owner decision 2026-12-27).

This is a scoped stub on purpose. Plan it with `plan-proposal` before implementation. The plan must first confirm the shutdown with one live call, re-check Google's current model and the latest SDK, add the spec deltas and resolve the `Docs:` line.

## What Changes

- Bump `@google/genai` to 3.x in `packages/video-production`.
- Move rendering from `models.generateVideos` to `interactions.create` with Google's current video model, Gemini Omni Flash (`gemini-omni-1.2-flash`).
- Adapt model aliases, prompts, CLI flags and the two Veo skills to what the new model supports.
- Add a test that runs the real SDK with a fake `fetch`. Today's tests inject `clientFactory`, so they would not notice that the call throws.

Evidence so far (spike with a fake `fetch`, and Google's docs):

- 3.12.0 sends `interactions.create` with an image, a prompt and `response_format { type: "video", aspect_ratio, resolution, duration, delivery: "uri" }` to `/v1/interactions`. Google's REST examples use `/v1beta`. Which version serves this model is `unverified`.
- With `delivery: "uri"` the flow is: create, poll `files.get` until `ACTIVE`, then `files.download`. That fits the existing `VeoClient` interface (`render.ts:43-47`).
- Negative prompts are not supported and must be merged into the prompt.
- Aspect ratios are 16:9 and 9:16. Resolutions are 360p, 720p (default), 1080p and 4k; the last two are upscaled.
- Clips are 3 to 15 seconds, 10 by default. Up to 6 reference images are allowed; we send at most 3.
- The effect of `seed` on video is `unverified`.

Questions for planning:

- What do the old aliases (`standard`, `fast`, `veo3.1`, `veo-3.1`) do: map to the new model, or fail with a hint?
- What happens to `seed`, `--enhance-prompt` and other flags the new model may not support?
- Does the CLI keep the name `pi-veo`?
- How many paid test renders may the plan use?

Rejected by the owner: rendering through Google's enterprise platform (needs a Google Cloud project), and retiring `pi-veo render`.

## Capabilities

### New Capabilities

TBD during planning.

### Modified Capabilities

- `video-production-render`: names `generateVideos`, `negativePrompt`, the Veo aliases and the default model.
- `video-production-cli` and others: TBD during planning.

## Impact

- Packages: `packages/video-production` (`src/render.ts`, `src/shots.ts`, `src/bin/veo.ts`, tests, README, the skills `veo-generator` and `veo-showreel-production-kit`), `pnpm-lock.yaml`.
- Users: rendering needs the same Gemini API key. Cost per clip can change; check Google's price list during planning.
- Not affected: `pi-veo export render` (hands the shots to pi-video-gen).
- Related: `upgrade-ai-sdks` (evidence in its design.md, "`@google/genai`" and D3).
- Docs: TBD during planning. `packages/docs-site/src/content/docs/tools/bundled-tools.mdx` mentions Veo.
- Mockup: TBD during planning (a CLI change, so probably none).

## Discipline Skills

- `security-hardening`: the renderer handles the user's API key and downloads files from a URI in the response.
- `observability-instrumentation`: external call with polling, errors and cost.
- `stable-tests`: the new test covers a poll loop.
- `review-code`: before commit.
