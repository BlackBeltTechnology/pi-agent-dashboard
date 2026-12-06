/**
 * Second-provider handling (test-plan #BX6). pi drops a whole extension whose
 * load-time tool name clashes, so the tool registers at session_start only when
 * no other `browser` tool exists; otherwise it warns once and stays out of the
 * way. See change: add-dashboard-browser-tool.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeHarness, resetBrowserState } from "./browser-tool-harness.js";

beforeEach(resetBrowserState);

const OLD = { name: "browser" };
const ctx = () => ({ ui: { notify: vi.fn() }, sessionManager: { getSessionId: () => "s" } });
const fresh = (deps = {}) => makeHarness(undefined, deps, false);

describe("registration at session_start", () => {
  it("registers nothing while loading and calls getAllTools only at session_start", () => {
    const h = fresh();
    expect(h.tool).toBeUndefined();
    expect(h.getAllTools).not.toHaveBeenCalled();
    h.start(ctx());
    expect(h.getAllTools).toHaveBeenCalledTimes(1);
    expect(h.tool?.name).toBe("browser");
  });

  it("another provider's `browser` → no registration, exactly one notify naming the package and settings.json packages", () => {
    const h = fresh();
    h.getAllTools.mockReturnValue([OLD]);
    const c = ctx();
    h.start(c);
    h.start(c);
    expect(h.tool).toBeUndefined();
    expect(c.ui.notify).toHaveBeenCalledTimes(1);
    const msg = c.ui.notify.mock.calls[0]?.[0] as string;
    expect(msg).toContain("npm:pi-agent-browser");
    expect(msg).toContain("settings.json");
    expect(msg).toContain("packages");
  });

  it("no other `browser` tool → registers once, no notify, even across repeated session_start", () => {
    const h = fresh();
    const c = ctx();
    h.start(c);
    const first = h.tool;
    h.getAllTools.mockReturnValue([OLD]); // our own tool now appears in the registry
    h.start(c);
    expect(h.tool).toBe(first);
    expect(c.ui.notify).not.toHaveBeenCalled();
  });

  it("a throwing getAllTools still registers the tool and never propagates", () => {
    const h = fresh();
    h.getAllTools.mockImplementation(() => {
      throw new Error("not ready");
    });
    expect(() => h.start(ctx())).not.toThrow();
    expect(h.tool?.name).toBe("browser");
  });

  it("a throwing notify never propagates", () => {
    const h = fresh();
    h.getAllTools.mockReturnValue([OLD]);
    const c = ctx();
    c.ui.notify.mockImplementation(() => {
      throw new Error("ui");
    });
    expect(() => h.start(c)).not.toThrow();
  });

  it("never writes settings.json", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bt-clash-"));
    const file = path.join(dir, "settings.json");
    fs.writeFileSync(file, '{"packages":["npm:pi-agent-browser"]}');
    const before = fs.readFileSync(file);
    const h = fresh({ homedir: () => dir });
    h.getAllTools.mockReturnValue([OLD]);
    h.start(ctx());
    expect(fs.readFileSync(file).equals(before)).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
