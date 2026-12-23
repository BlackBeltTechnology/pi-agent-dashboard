import { expect, it, vi } from "vitest";
import { hitLines } from "../output.js";

// What Node 22.19 removes, the oldest version `tix` supports, differs from later ones. Here it is colours only.
vi.mock("node:util", async (original) => ({
  ...(await original<typeof import("node:util")>()),
  stripVTControlCharacters: (text: string) => text.replace(/\u001B\[[\d;]*m/g, ""),
}));

const shown = (snippet: string): string => hitLines([{ key: "T-1", title: "t", status: "todo", statusCategory: "todo", assignee: "", rank: null, field: "title", snippet }]).replace("T-1  todo  -  t  ", "");

it("removes whole control strings, whatever the version of Node does (E110)", () => {
  const E = "\u001B";
  expect(shown(`a ${E}]52;c;ZX+Zp/bA==\u0007 b`)).toBe("a b");
  expect(shown(`a ${E}]52;c;ZX+Zp/bA==${E}\\ b`)).toBe("a b");
  expect(shown(`a ${E}]8;;https://evil.example/?a=b c${E}\\link${E}]8;;${E}\\ b`)).toBe("a link b");
  expect(shown(`a ${E}P1$r0m${E}\\ \u009D0;title\u009C b`)).toBe("a b");
  expect(shown(`a ${E}]0;never ended`)).toBe("a ]0;never ended");
});

// A pattern that looks for the end from every introducer would run into the test's time limit.
it("copes with many introducers without an end", () => {
  expect(shown("\u001B]".repeat(200_000))).toHaveLength(300);
  expect(shown("\u009Dx".repeat(200_000))).toHaveLength(300);
});
