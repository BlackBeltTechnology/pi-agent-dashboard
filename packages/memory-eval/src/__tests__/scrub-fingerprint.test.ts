import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { SCRUB_RULES, scrubRulesFingerprint } from "../scrub.js";

/**
 * The scrub rule table is hashed into every judge cache key. Moving its regexes
 * into `@blackbelt-technology/pi-dashboard-shared/secret-patterns.js` must not
 * change a single source, flag or replacement, or every verdict is re-judged.
 * See change: add-self-improvement-memory (task 2.3).
 */
describe("scrub rules fingerprint", () => {
  it("is unchanged by the secret-patterns extraction", () => {
    expect(createHash("sha1").update(scrubRulesFingerprint()).digest("hex")).toBe(
      "bd287203bc1996ca3c41da5c52634a8315209668",
    );
    expect(SCRUB_RULES.map((r) => r.kind)).toEqual([
      "private-key", "auth-header", "jwt", "sk-key", "github-token", "gitlab-token",
      "slack-token", "aws-key", "url-userinfo", "secret-flag", "secret-assignment",
    ]);
  });
});
