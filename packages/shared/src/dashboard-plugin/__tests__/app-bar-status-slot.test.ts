/**
 * `app-bar-status` slot taxonomy (test-plan #E1).
 * See change: add-app-bar-status-slot.
 */
import { describe, expect, expectTypeOf, it } from "vitest";
import type { AnyPluginContext, SlotPropsMap } from "../slot-props.js";
import { SLOT_DEFINITIONS, type SlotPredicateInput } from "../slot-types.js";

describe("app-bar-status slot", () => {
  it("is a many / react-only slot", () => {
    expect(SLOT_DEFINITIONS["app-bar-status"]).toMatchObject({ multiplicity: "many", payloadTier: "react-only" });
  });

  it("has no session prop and predicate input never", () => {
    expectTypeOf<SlotPropsMap["app-bar-status"]>().toEqualTypeOf<{ pluginContext: AnyPluginContext }>();
    expectTypeOf<SlotPredicateInput<"app-bar-status">>().toBeNever();
  });
});
