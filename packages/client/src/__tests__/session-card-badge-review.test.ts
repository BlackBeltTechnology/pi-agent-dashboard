/**
 * Every in-repo `session-card-badge` claim is reviewed as per-session
 * (test-plan #E8). See change: add-app-bar-status-slot (D7).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import * as url from "node:url";
import { describe, expect, it } from "vitest";
import { cardBadgeReviewProblems, SESSION_CARD_BADGE_REVIEW } from "../test-support/session-card-badge-review.js";

const packagesDir = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), "../../..");

/** `session-card-badge` claims of every plugin manifest in the repository. */
function manifestClaims(): Array<{ pluginId: string; component: string }> {
  return fs.readdirSync(packagesDir).flatMap((dir) => {
    const file = path.join(packagesDir, dir, "package.json");
    if (!fs.existsSync(file)) return [];
    const manifest = JSON.parse(fs.readFileSync(file, "utf8"))["pi-dashboard-plugin"];
    return ((manifest?.claims ?? []) as Array<{ slot: string; component: string }>)
      .filter((c) => c.slot === "session-card-badge")
      .map((c) => ({ pluginId: manifest.id as string, component: c.component }));
  });
}

describe("session-card-badge review list (#E8)", () => {
  it("covers exactly the repository's claims: goal, automation and agent-teams", () => {
    const claims = manifestClaims();
    expect(claims.map((c) => c.pluginId).sort()).toEqual(["agent-teams", "automation", "goal"]);
    expect(cardBadgeReviewProblems(claims, SESSION_CARD_BADGE_REVIEW)).toEqual([]);
    for (const row of SESSION_CARD_BADGE_REVIEW) expect(row.reason.length).toBeGreaterThan(0);
  });

  it("a claim without a row names the plugin, the component and app-bar-status", () => {
    const [problem, ...rest] = cardBadgeReviewProblems([{ pluginId: "obs", component: "ObsBadge" }], []);
    expect(rest).toEqual([]);
    expect(problem).toContain("obs");
    expect(problem).toContain("ObsBadge");
    expect(problem).toContain("app-bar-status");
  });

  it("a row without a claim names the row", () => {
    const [problem, ...rest] = cardBadgeReviewProblems([], [{ pluginId: "gone", component: "GoneBadge", reason: "x" }]);
    expect(rest).toEqual([]);
    expect(problem).toContain("gone / GoneBadge");
  });
});
