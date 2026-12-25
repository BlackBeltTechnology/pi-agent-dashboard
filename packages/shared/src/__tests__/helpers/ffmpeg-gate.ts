import { expect } from "vitest";

/** Checks the line of a workflow's `pool` step that decides whether the shard installs ffmpeg. */
export function expectFfmpegGate(poolScript: string | undefined): void {
  const line = poolScript?.split("\n").find((l) => l.includes('echo "ffmpeg=true" >> "$GITHUB_OUTPUT"')) ?? "";
  expect(line).toContain('[ "$UNENUMERATED" = "true" ] ||');
  const pattern = new RegExp(/grep -qE '([^']+)' assigned\.txt/.exec(line)?.[1] ?? "(?!)");
  expect("packages/video-production/src/__tests__/footage-redaction.test.ts").toMatch(pattern);
  expect("packages/music-production/src/__tests__/pytest-quick-tier.test.ts").toMatch(pattern);
  expect("packages/video-production/src/__tests__/mux.test.ts").not.toMatch(pattern);
}
