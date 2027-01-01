/** `obsCue()` — every row of the design D10 table, and the order across instances (test-plan #E20). See change: add-app-bar-status-slot. */
import { describe, expect, it } from "vitest";
import type { InstanceStatus } from "../api.js";
import { leadingCue, type ObsCue, obsCue } from "../obs-cue.js";

const st = (state: string, over: Partial<InstanceStatus> = {}): InstanceStatus => ({ id: "obs", mode: "attached", state, ...over });

describe("#E20 obsCue", () => {
  it.each(["healthy", "idle"])("%s: live data decides, no live data = connected, liveError = attention", (state) => {
    expect(obsCue(st(state, { live: { recording: true, virtualCam: true } }))).toBe("recording");
    expect(obsCue(st(state, { live: { recording: false, virtualCam: true } }))).toBe("vcam");
    expect(obsCue(st(state, { live: { recording: false, virtualCam: null } }))).toBe("connected");
    expect(obsCue(st(state))).toBe("connected");
    expect(obsCue(st(state, { liveError: "auth-failed" }))).toBe("attention");
  });

  it.each<[string, ObsCue]>([
    ["blocked", "blocked"],
    ["failed", "attention"],
    ["stop-failed", "attention"],
    ["unavailable", "attention"],
    ["stopped", "stopped"],
    ["stopping", "stopped"],
    ["starting", "stopped"],
    ["not-added", "stopped"],
    ["unknown", "attention"],
    ["no-server", "attention"],
  ])("%s → %s", (state, cue) => {
    expect(obsCue(st(state))).toBe(cue);
  });

  it("across instances: recording, virtual camera, attention, blocked, connected, not running; the first listed wins a tie", () => {
    const all = [
      st("stopped", { id: "a" }),
      st("healthy", { id: "b" }),
      st("blocked", { id: "c" }),
      st("failed", { id: "d" }),
      st("healthy", { id: "e", live: { virtualCam: true } }),
      st("healthy", { id: "f", live: { recording: true } }),
      st("idle", { id: "g", live: { recording: true } }),
    ];
    const order = [];
    for (let rest = all.slice(0, 6); rest.length > 0; ) {
      const lead = leadingCue(rest);
      order.push(lead?.instance.id);
      rest = rest.filter((i) => i !== lead?.instance);
    }
    expect(order).toEqual(["f", "e", "d", "c", "b", "a"]);
    expect(leadingCue(all)).toMatchObject({ cue: "recording", instance: { id: "f" } });
    expect(leadingCue([])).toBeUndefined();
  });
});
