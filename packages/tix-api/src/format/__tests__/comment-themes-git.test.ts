import { expect, it } from "vitest";
import { config, tree } from "./helpers/fixture.js";
import { checkLanding } from "./helpers/git.js";

it("keeps a comment valid when its theme leaves the config (E243)", () => {
  const build = (themes: string[]) =>
    tree({ config: config((c) => (c.comment_themes = themes.map((theme) => ({ theme, pattern: "x" })))), tickets: { "T-1": { comments: "### 2026-11-05 10:00 · Jane Doe · c-1\nthemes: legacy\n\nx\n" } } });
  expect(checkLanding(build(["legacy"]), build([]))).toMatchObject([{ rule: "theme-unconfigured", severity: "warning", message: expect.stringContaining("legacy") }]);
});
