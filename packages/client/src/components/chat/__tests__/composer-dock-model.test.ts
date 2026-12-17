/**
 * Fixed dock lane order with the Preview lane after OpenSpec (test-plan #E1).
 * See change: move-canvas-server-chip-to-dock-lane (tasks 2.1, 2.5).
 */
import { describe, expect, it } from "vitest";
import { type DockLane, type DockLaneKey, orderLanes } from "../composer-dock-model.js";

const lane = (key: DockLaneKey): DockLane => ({ key, label: key, icon: null, title: key, summary: "1", summaryText: key, expandable: false });

describe("orderLanes", () => {
  it("E1: sorts Processes, Changes, OpenSpec, Preview, Queue, Side thread, Context", () => {
    const keys: DockLaneKey[] = ["processes", "changes", "openspec", "preview", "queue", "btw", "context"];
    expect(orderLanes([...keys].reverse().map(lane)).map((l) => l.key)).toEqual(keys);
  });

  it("keeps the Preview lane (never dropped as an unknown key)", () => {
    expect(orderLanes([lane("preview"), null, false]).map((l) => l.key)).toEqual(["preview"]);
  });
});
