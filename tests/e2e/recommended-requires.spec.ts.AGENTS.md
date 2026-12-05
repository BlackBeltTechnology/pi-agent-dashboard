# recommended-requires.spec.ts — index

Playwright E2E for recommended-extension `requires` probe (change: align-pi-080-and-publish-baseline-packages, Piece A). Opens Settings → Packages → PackageBrowser → RecommendedExtensions; asserts `recommended-requires-@blackbelt-technology/pi-dashboard-video-transcription` badge visible + contains `ffmpeg` (declared `requires.binaries`). Asserts `recommended-requires-pi-web-access` absent (no `requires` declaration). Uses `gotoDashboard`, `byTestId`. State-not-asserted: satisfied vs missing is environment-bound.

Summary (moved from directory AGENTS.md row): E2E for recommended-extension `requires` probe.
