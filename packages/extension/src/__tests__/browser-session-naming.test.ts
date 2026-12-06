/**
 * The session is named in the result text (test-plan #BE9). See change: add-dashboard-browser-tool.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { sessionName } from "../browser-tool.js";
import { makeHarness, resetBrowserState } from "./browser-tool-harness.js";

beforeEach(resetBrowserState);

const A = "0190a000-0000-7000-8000-00000000000a";
const B = "0190a000-0000-7000-8000-00000000000b";
const C = "0190a000-0000-7000-8000-00000000000c";

describe("named in result text", () => {
  it("first call, every connect; not later calls; not after reload; again after new/fork", async () => {
    const h = makeHarness();
    const nameA = sessionName(A);
    const r1 = await h.run("open https://x", { sid: A });
    const r2 = await h.run("snapshot -i", { sid: A });
    const rc = await h.run("connect ws://h/ws/browser-cdp/g?ticket=t1", { sid: A });
    const r4 = await h.run("get title", { sid: A });
    expect(h.text(r1)).toContain(nameA);
    expect(h.text(r2)).not.toContain(nameA);
    expect(h.text(rc)).toContain(nameA);
    expect(h.text(r4)).not.toContain(nameA);
    for (const r of [r1, r2, rc, r4]) expect(r.details.session).toBe(nameA);

    const h2 = makeHarness(); // reload: re-instantiated, same state map
    expect(h2.text(await h2.run("snapshot", { sid: A }))).not.toContain(nameA);
    expect(h2.text(await h2.run("snapshot", { sid: B }))).toContain(sessionName(B));
    expect(h2.text(await h2.run("snapshot", { sid: C }))).toContain(sessionName(C));
  });

  it("refusals and pre-flight errors do not consume the flag", async () => {
    const h = makeHarness();
    await h.run("close --all", { sid: A });
    await h.run("--session default open u", { sid: A });
    const first = await h.run("open https://x", { sid: A });
    const second = await h.run("snapshot", { sid: A });
    expect(h.text(first)).toContain(sessionName(A));
    expect(h.text(second)).not.toContain(sessionName(A));
  });

  it("a missing CLI does not consume the flag", async () => {
    let installed = false;
    const h = makeHarness((argv) => (argv[0] === "--version" ? (installed ? { code: 0, stdout: "0.41.2" } : { code: 127, stderr: "ENOENT" }) : undefined));
    const err = await h.run("open https://x", { sid: A });
    expect(err.isError).toBe(true);
    installed = true;
    const ok = await h.run("open https://x", { sid: A });
    const next = await h.run("snapshot", { sid: A });
    expect(h.text(ok)).toContain(sessionName(A));
    expect(h.text(next)).not.toContain(sessionName(A));
  });
});
