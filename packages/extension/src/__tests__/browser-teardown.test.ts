/**
 * Teardown matrix and sequences (test-plan #BE8). See change: add-dashboard-browser-tool.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { sessionName } from "../browser-tool.js";
import { makeHarness, OWN, resetBrowserState, SID } from "./browser-tool-harness.js";

beforeEach(resetBrowserState);

const closes = (h: ReturnType<typeof makeHarness>) => h.calls.filter((c) => c.includes("close") && c[0] === "--session");

describe("session_shutdown matrix", () => {
  for (const reason of ["quit", "new", "resume", "fork", "reload"]) {
    for (const used of [false, true]) {
      for (const attached of [false, true]) {
        const expected = reason !== "reload" && used && !attached ? 1 : 0;
        it(`${reason} used=${used} attached=${attached} → ${expected} close`, async () => {
          const h = makeHarness();
          if (attached) await h.run("connect ws://h/ws/browser-cdp/g?ticket=t");
          else if (used) await h.run("open https://x");
          const before = closes(h).length;
          await h.shutdown(reason);
          expect(closes(h).length - before).toBe(expected);
          if (expected) expect(closes(h).at(-1)).toEqual(["--session", OWN, "close"]);
        });
      }
    }
  }

  it("a never-used session starts no process at all", async () => {
    const h = makeHarness();
    await h.shutdown("quit");
    expect(h.exec).not.toHaveBeenCalled();
  });
});

describe("sequences", () => {
  it("used → reload → quit closes once (state survives re-instantiation)", async () => {
    const h1 = makeHarness();
    await h1.run("open https://x");
    await h1.shutdown("reload");
    expect(closes(h1)).toHaveLength(0);
    const h2 = makeHarness(); // re-instantiated extension, same globalThis state
    await h2.shutdown("quit");
    expect(closes(h2)).toHaveLength(1);
  });

  it("attached → reload → quit never closes", async () => {
    const h1 = makeHarness();
    await h1.run("connect ws://h/ws/browser-cdp/g?ticket=t");
    await h1.shutdown("reload");
    const h2 = makeHarness();
    await h2.shutdown("quit");
    expect(closes(h1).concat(closes(h2))).toHaveLength(0);
  });

  it("attached → fork never closes", async () => {
    const h = makeHarness();
    await h.run("connect ws://h/ws/browser-cdp/g?ticket=t");
    await h.shutdown("fork");
    expect(closes(h)).toHaveLength(0);
  });

  it("used → new closes the old name, a later session with a new id closes its own name", async () => {
    const h = makeHarness();
    await h.run("open https://x");
    await h.shutdown("new");
    const other = "0190a000-0000-7000-8000-0000000000aa";
    await h.run("open https://y", { sid: other });
    await h.shutdown("quit", other);
    expect(closes(h).map((c) => c[1])).toEqual([OWN, sessionName(other)]);
  });

  it("an explicit --session only never closes anything (not even on quit)", async () => {
    const h = makeHarness();
    await h.run("--session mytask open https://x");
    await h.shutdown("quit");
    expect(closes(h)).toHaveLength(0);
    void SID;
  });
});
