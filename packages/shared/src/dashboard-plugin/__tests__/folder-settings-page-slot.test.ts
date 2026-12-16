/**
 * `folder-settings-page` slot taxonomy (test-plan #E30, shared half).
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
import { describe, expect, expectTypeOf, it } from "vitest";
import type { SlotPropsMap } from "../slot-props.js";
import type { CoreSlotId, SlotId } from "../slot-types.js";
import { SLOT_DEFINITIONS, type SlotPredicateInput } from "../slot-types.js";

describe("folder-settings-page slot", () => {
  it("is a many / react-only slot", () => {
    expect(SLOT_DEFINITIONS["folder-settings-page"].multiplicity).toBe("many");
    expect(SLOT_DEFINITIONS["folder-settings-page"].payloadTier).toBe("react-only");
  });

  it("has predicate input never and props { cwd: string }", () => {
    expectTypeOf<SlotPredicateInput<"folder-settings-page">>().toBeNever();
    expectTypeOf<SlotPropsMap["folder-settings-page"]>().toEqualTypeOf<{ cwd: string }>();
  });

  it("is part of the SlotId union (coverage assertions in slot-types/slot-props compile)", () => {
    expectTypeOf<"folder-settings-page">().toExtend<SlotId>();
    const covered: { [K in CoreSlotId]: SlotPropsMap[K] } | undefined = undefined;
    expect(covered).toBeUndefined();
  });
});
