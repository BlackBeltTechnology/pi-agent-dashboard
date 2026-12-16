/**
 * Plugin-scoped slot ids (`plugin:<owner>:<slot>`) — grammar
 * and the removal of the host-owned `automation-action-editor` id.
 * See change: decouple-automation-plugin-core-hooks.
 */
import { describe, expect, it } from "vitest";
import { isPluginSlotId, SLOT_DEFINITIONS } from "../slot-types.js";

describe("plugin-scoped slot ids", () => {
  it.each(["plugin:automation:action-editor", "plugin:a:b", "plugin:my-plugin:x1"])("accepts %s", (id) => {
    expect(isPluginSlotId(id)).toBe(true);
  });

  it.each(["plugin::x", "plugin:x:", "plugin:X:y", "plugin:a:b:c", "automation-action-editor", "settings-section", "plugin:1a:b", ""])(
    "rejects %s",
    (id) => {
      expect(isPluginSlotId(id)).toBe(false);
    },
  );

  it("host-owned definitions no longer name any plugin", () => {
    expect(Object.keys(SLOT_DEFINITIONS)).not.toContain("automation-action-editor");
  });
});
