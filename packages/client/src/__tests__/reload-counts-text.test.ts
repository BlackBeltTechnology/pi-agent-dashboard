/**
 * Reload + deferred counts in settings-save / Radius MCP result text.
 * See change: fix-reload-during-run (test-plan #F4).
 */
import { describe, expect, it } from "vitest";
import { radiusMcpDoneText, savedReloadText } from "../lib/reload-counts-text.js";

describe("reload + deferred counts text (F4)", () => {
  it("settings save {reloadedSessions:1, deferredSessions:1} names 1 reloaded + 1 deferred", () => {
    expect(savedReloadText("piSettings", 1, 1)).toBe("Saved. Reloaded 1 connected session(s); 1 waiting until idle.");
    expect(savedReloadText("retry", 1, 1)).toBe("Saved. Reloaded 1 connected session(s); 1 waiting until idle.");
  });
  it("Radius answer {reloaded:2, deferred:1} names 2 reloaded + 1 deferred", () => {
    expect(radiusMcpDoneText(2, 1)).toBe("Radius MCP configured — 2 session(s) reloaded, 1 waiting until idle");
  });
  it("no deferred → the original wording", () => {
    expect(savedReloadText("piSettings", 2, 0)).toBe("Saved. Reloaded 2 connected session(s).");
    expect(savedReloadText("retry", 2)).toBe("Saved. Reloaded 2 connected session(s).");
    expect(radiusMcpDoneText(2)).toBe("Radius MCP configured — 2 session(s) reloaded");
  });
});
