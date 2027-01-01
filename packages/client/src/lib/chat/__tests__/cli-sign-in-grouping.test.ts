import { toolCallPrefKey } from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import { expect, it } from "vitest";
import type { ChatMessage } from "../event-reducer.js";
import { groupToolBursts } from "../group-tool-bursts.js";

const call = (id: string, toolName: string): ChatMessage =>
  ({ id, role: "toolResult", content: "", toolName, toolCallId: id, args: { tool: "gh" }, result: "{}", toolStatus: "complete", timestamp: 1 }) as ChatMessage;

// See change: add-mid-turn-tool-oauth. A card inside a collapsed group could not be answered.
it("a sign-in is never folded into a group of tool calls, nor hidden with them", () => {
  const rows = groupToolBursts([call("a", "bash"), call("b", "cli_sign_in"), call("c", "cli_sign_in"), call("d", "cli_sign_in"), call("e", "bash")]);
  expect(rows.map((r) => ("type" in r ? r.type : (r as ChatMessage).id))).toEqual(["burst", "b", "c", "d", "burst"]);
  expect(toolCallPrefKey("cli_sign_in")).toBeNull();
});
