// Notices, warnings and failures of the API as results (test-plan E6, E38, E40, E45, X11, X27–X29).
import { rmSync } from "node:fs";
import type { SearchResult } from "@blackbelt-technology/tix-api/api";
import { openTickets, TicketError } from "@blackbelt-technology/tix-api/api";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { found, hit, linesOf, search, stubSearch, textOf } from "./helpers/tool.js";
import { ticketTree, titled } from "./helpers/tree.js";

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

async function useTree(...args: Parameters<typeof ticketTree>) {
  const tree = await ticketTree(...args);
  vi.stubEnv("TIX_ROOT", tree.root);
  return tree;
}

it("E6: a warning is one line and does not hide the hits", async () => {
  await useTree({ "JNG-1": titled("Walrus") });
  const result = await search({ query: "walrus", filters: [{ field: "status", op: "in", value: ["todo", "wip"] }] });
  expect(result.isError).toBeUndefined();
  expect(result.details.hits).toMatchObject([{ key: "JNG-1" }]);
  expect(linesOf(result).filter((line) => line.includes("wip"))).toHaveLength(1);
  expect(result.details.warnings).toMatchObject([{ code: "filter-unknown-value" }]);
});

it("E38: a config that does not parse is named with its first error", async () => {
  const tree = await useTree({ "JNG-1": titled("Walrus") });
  tree.write("tickets/config.yaml", "workflow:\n  states: [todo\n");
  const result = await search({ query: "walrus" });
  expect(result.isError).toBeUndefined();
  expect(textOf(result)).toMatch(/^tickets config invalid at tickets\/config\.yaml: .+ — run `tix validate`$/);
  expect(result.details.hits).toEqual([]);
});

it("a config that breaks its schema is invalid too", async () => {
  const tree = await useTree({ "JNG-1": titled("Walrus") });
  tree.editConfig((config) => {
    config.search_weights = [{ when: {}, factor: "much" }];
  });
  const result = await search({ query: "walrus" });
  expect(result.isError).toBeUndefined();
  expect(textOf(result)).toMatch(/^tickets config invalid at tickets\/config\.yaml: /);
});

it("E40: a missing config schema is told apart from a broken config", async () => {
  const tree = await useTree({ "JNG-1": titled("Walrus") });
  rmSync(tree.path("tickets/.schema/config.json"));
  const result = await search({ query: "walrus" });
  expect(result.isError).toBeUndefined();
  expect(textOf(result)).toMatch(/^tickets config schema invalid at tickets\/\.schema\/config\.json: .+ — run `tix validate`$/);
  expect(result.details.hits).toEqual([]);
});

it("E45: a damaged ticket is counted and named, the others are found", async () => {
  const tree = await useTree({ "JNG-10": titled("One okapizz"), "JNG-11": titled("Two okapizz") });
  tree.replace("tickets/JNG-11/ticket.md", /^title:.*$/m, "<<<<<<< HEAD\ntitle: okapizz\n=======\ntitle: other\n>>>>>>> theirs");
  const result = await search({ query: "okapizz" });
  expect(result.isError).toBeUndefined();
  expect(result.details.hits).toMatchObject([{ key: "JNG-10" }]);
  expect(linesOf(result).filter((line) => /^1 ticket\(s\) skipped: .*`tix validate`$/.test(line))).toHaveLength(1);
  expect(result.details.diagnostics).toEqual([{ key: "JNG-11", reason: expect.stringMatching(/./) }]);
  expect(result.details.warnings).toEqual([]);
});

it.each<[string, () => SearchResult]>([
  [
    "rejects as cancelled",
    () => {
      throw new TicketError("cancelled", "the operation was cancelled");
    },
  ],
  [
    "fails in another way",
    () => {
      throw new Error("database is closed");
    },
  ],
  ["still answers", () => found({ hits: [hit()] })],
])("X11: aborting the call gives a cancelled result when the search %s", async (_what, end) => {
  const stub = stubSearch(async (_query, _options, call) => {
    await new Promise((resolve) => call?.signal?.addEventListener("abort", resolve));
    return end();
  });
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 100);
  const result = await search({ query: "a" }, undefined, controller.signal);
  expect(textOf(result)).toBe("ticket_search: cancelled");
  expect(result.isError).toBeUndefined();
  expect(stub.mock.calls[0][2]?.signal).toBe(controller.signal);
  expect(vi.mocked(openTickets).mock.calls[0][1]?.signal).toBe(controller.signal);
});

it("X27: a stale index is said next to the hits", async () => {
  stubSearch(async () => found({ hits: [hit(), hit({ key: "JNG-2" })], notices: [{ code: "index-stale", message: "stale" }] }));
  const result = await search({ query: "a" });
  expect(result.isError).toBeUndefined();
  expect(result.details.hits).toHaveLength(2);
  expect(linesOf(result)).toContain("ticket index not up to date; recent changes may be missing");
  expect(result.details.stale).toBe(true);
  expect(JSON.parse(textOf(await search({ query: "a", format: "json" }))).notes).toEqual(["ticket index not up to date; recent changes may be missing"]);
});

it.each([
  [new TicketError("io", "reading x: EACCES"), "ticket_search: io: reading x: EACCES"],
  [new Error("boom\n2  JNG-9 fake"), "ticket_search: search failed: boom 2 JNG-9 fake"],
])("X28: %s becomes an error result", async (error, text) => {
  stubSearch(async () => {
    throw error;
  });
  const result = await search({ query: "a" });
  expect(result.isError).toBe(true);
  expect(textOf(result)).toBe(text);
});

it("X29: an operator the field does not take is an error with the API's message", async () => {
  await useTree({ "JNG-1": titled("Walrus") });
  const result = await search({ query: "walrus", filters: [{ field: "status", op: "gte", value: "todo" }] });
  expect(result.isError).toBe(true);
  expect(textOf(result)).toMatch(/^ticket_search: the filter `status` does not take `gte`/);
});
