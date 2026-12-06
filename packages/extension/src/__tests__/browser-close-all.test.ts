/**
 * `close --all` refusal on parsed argv only (test-plan #BE3). See change: add-dashboard-browser-tool.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { makeHarness, OWN, resetBrowserState } from "./browser-tool-harness.js";

beforeEach(resetBrowserState);

const refused = ["close --all", "close --all=true", "quit --all", "exit --all", "--session=t close --all", "--session t close --all", "close --session t --all"];
const allowed = ["close", "close --allow", "close --allx", `eval "console.log('--all')"`, `fill @e1 "--all"`, "click --all", "open https://x/?q=--all"];

describe("close --all", () => {
  for (const cmd of refused) {
    it(`refuses ${cmd}`, async () => {
      const h = makeHarness();
      const r = await h.run(cmd);
      expect(r.isError).toBe(true);
      expect(h.text(r)).toContain("close");
      expect(h.calls).toEqual([]);
    });
  }
  for (const cmd of allowed) {
    it(`runs ${cmd}`, async () => {
      const h = makeHarness();
      const r = await h.run(cmd);
      expect(r.isError).toBeFalsy();
      const last = h.calls.at(-1) as string[];
      expect(h.calls.filter((c) => c[0] !== "--version")).toHaveLength(1);
      expect(last[0]).toBe("--session");
      expect(last[1]).toBe(OWN);
      if (cmd.startsWith("eval")) expect(last).toContain("console.log('--all')");
      if (cmd.startsWith("fill")) expect(last.at(-1)).toBe("--all");
    });
  }
});
