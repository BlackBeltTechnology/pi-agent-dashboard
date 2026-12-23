import { beforeAll, describe, expect, it } from "vitest";
import { type JngText, jngTexts } from "../../../test-support/generator.js";
import { measure, type Share } from "../../../test-support/quality.js";
import { World } from "../../../test-support/world.js";

// Real texts, so that a change of ranking or matching shows up as it would for a user (design A5, Evidence).
describe("finding a ticket somebody half remembers (task 6.3)", () => {
  let shares: Record<string, Share> = {};
  let texts: JngText[] = [];

  beforeAll(async () => {
    texts = jngTexts();
    const markdown = (text: string) => text.replace(/^(?=#|\s*(?:```|~~~))/gm, "- ");
    // With git, for the index to stay between the searches.
    const world = await World.create({}, { origin: false, config: (c) => (c.prefix = "JNG") });
    world.seed(
      Object.fromEntries(
        texts.map((t) => [
          t.key,
          {
            status: t.closed ? "done" : "todo",
            static: { title: JSON.stringify(t.title.replaceAll('"', "'").replaceAll("\\", "/")) },
            description: `${markdown(t.description)}\n`,
            ...(t.comments.length > 0 ? { comments: t.comments.map((c, i) => `### 2026-12-02 10:0${i} · Anna Szabó · c-${i + 1}\n\n${markdown(c)}\n`).join("\n") } : {}),
          },
        ]),
      ),
    );
    shares = await measure(await world.open(), texts);
  }, 120_000);

  it("holds 300 tickets without addresses or people", () => {
    expect(texts).toHaveLength(300);
    const all = JSON.stringify(texts);
    expect((all.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) ?? []).filter((a) => !a.startsWith("user@example.com"))).toEqual([]);
    expect(all).not.toMatch(/https?:\/\/(?!example\.com|localhost)/);
  });

  it("always finds a key and a full title", () => {
    expect(shares.key).toMatchObject({ queries: 300, top10: 100, first: 100 });
    expect(shares.title.top10).toBe(100);
    expect(shares["closed title"].top10).toBe(100);
  });

  it.each([
    ["3 title words", 99],
    ["2 title words", 95],
    ["3 title words, one cut", 97],
    // Falls below without the table for the beginnings of words.
    ["3 title words, two cut", 97],
    ["title and 2 description words", 97],
    ["title and 2 comment words", 97],
  ])("finds %s in at least %i%% of the cases", (kind, least) => {
    expect(shares[kind].queries).toBeGreaterThan(30);
    expect(shares[kind].top10).toBeGreaterThanOrEqual(least);
  });

});
