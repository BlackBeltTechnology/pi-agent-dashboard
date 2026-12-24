// What a hit looks like, and that the text in it is clean (test-plan E16, E50, E52, E53).
import type { SearchHit } from "@blackbelt-technology/tix-api/api";
import { openTickets } from "@blackbelt-technology/tix-api/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { found, hit, linesOf, search, stubSearch, textOf } from "./helpers/tool.js";
import { type Seed, ticketTree, titled } from "./helpers/tree.js";

vi.mock("@blackbelt-technology/tix-api/api", async (original) => {
  const api = await original<typeof import("@blackbelt-technology/tix-api/api")>();
  return { ...api, openTickets: vi.fn(api.openTickets) };
});

beforeEach(() => {
  vi.stubEnv("TIX_ROOT", undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.mocked(openTickets).mockReset();
});

it("E16: a hit carries its eight fields in the text, the JSON and the details", async () => {
  const { root } = await ticketTree({
    "JNG-10": titled("Late timeout", { status: "in-review", assignee: "Anna Szabó", description: "The walrusqux waits.\n", static: { rank: "7" } }),
  });
  vi.stubEnv("TIX_ROOT", root);
  const expected = {
    key: "JNG-10",
    title: "Late timeout",
    status: "in-review",
    status_category: "in-progress",
    assignee: "Anna Szabó",
    rank: 7,
    field: "description",
    snippet: "The walrusqux waits.",
  };
  const condensed = await search({ query: "walrusqux" });
  expect(condensed.details.hits).toEqual([expected]);
  expect(linesOf(condensed).slice(0, 2)).toEqual(["1  JNG-10  [in-review · in-progress] Late timeout  · Anna Szabó · rank 7", "   ↳ description: The walrusqux waits."]);
  expect(JSON.parse(textOf(await search({ query: "walrusqux", format: "json" }))).hits).toEqual([expected]);
});

it("a search without a match says so", async () => {
  stubSearch();
  expect(textOf(await search({ query: "a" }))).toBe("no matching tickets");
  expect(JSON.parse(textOf(await search({ query: "a", format: "json" })))).toEqual({ hits: [], notes: [] });
});

it("E50: the tool returns the tickets of the API in the API's order", async () => {
  const seeds: Record<string, Seed> = {};
  for (let i = 1; i <= 30; i++) {
    seeds[`JNG-${i}`] = titled(`Walrus ${"and more ".repeat(i % 7)}${i}`, { status: i % 3 === 0 ? "done" : "todo", description: `${"walrus ".repeat(i % 5)}text\n`, static: { priority: i % 2 ? "High" : "Low" } });
  }
  const { root } = await ticketTree(seeds);
  vi.stubEnv("TIX_ROOT", root);
  const filters = [{ field: "priority" as const, op: "eq" as const, value: "High" }];
  const api = await (await openTickets({ root, mode: "tree" })).search("walrus", { filters, limit: 10 });
  expect(api.hits).toHaveLength(10);
  const { details } = await search({ query: "walrus", filters, limit: 10 });
  expect(details.hits).toEqual(api.hits.map(({ statusCategory, ...rest }) => ({ ...rest, status_category: statusCategory })));
});

describe("cleaning", () => {
  const ESC = "\u001b";
  const INSIDE_A_FIELD = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

  it.each<[string, Partial<SearchHit>, Partial<SearchHit>]>([
    ["line breaks and a tab", { snippet: "first\r\n2  T-9  [done · done] fake\tend" }, { snippet: "first 2 T-9 [done · done] fake end" }],
    [
      "escape sequences",
      { snippet: `a ${ESC}[31mred${ESC}[0m b ${ESC}]8;;https://evil.example${ESC}\\link${ESC}]8;;${ESC}\\ c ${ESC}]52;c;ZXZpbA==\u0007 d` },
      { snippet: "a red b link c d" },
    ],
    ["bidi and zero-width characters", { title: "one\u202Etwo\u200Bthree", assignee: "Anna\u2066Szabó\uFEFF" }, { title: "one two three", assignee: "Anna Szabó" }],
    ["line and paragraph separators", { title: "one\u2028two\u2029three\u0085four" }, { title: "one two three four" }],
  ])("E52: %s", async (_what, dirty, clean) => {
    stubSearch(async () => found({ hits: [hit(dirty)] }));
    const condensed = await search({ query: "a" });
    const json = await search({ query: "a", format: "json" });
    for (const [shown] of [condensed.details.hits as SearchHit[], JSON.parse(textOf(json)).hits]) {
      expect(shown).toMatchObject(clean);
      for (const value of Object.values(shown)) expect(String(value)).not.toMatch(INSIDE_A_FIELD);
    }
    for (const line of linesOf(condensed)) {
      expect(line).not.toMatch(INSIDE_A_FIELD);
      expect(line).not.toMatch(/^2\s+T-9/);
    }
    for (const value of Object.values(clean)) expect(textOf(condensed)).toContain(value);
  });

  it.each([
    ["title", 200, "x"],
    ["snippet", 300, "x"],
    ["title", 200, "🦭"],
    ["snippet", 300, "🦭"],
  ] as const)("E53: a %s is cut to %i characters of %s", async (field, max, character) => {
    for (const length of [max, max + 1, 10_000]) {
      stubSearch(async () => found({ hits: [hit({ [field]: character.repeat(length) })] }));
      const [shown] = (await search({ query: "a" })).details.hits as SearchHit[];
      const kept = length === max ? character.repeat(max) : `${character.repeat(max - 1)}…`;
      expect(shown[field]).toBe(kept);
      expect(Array.from(shown[field])).toHaveLength(max);
    }
  });
});
