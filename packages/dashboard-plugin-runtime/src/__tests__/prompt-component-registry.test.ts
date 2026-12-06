/**
 * Core prompt registry pre-registers only core types (test-plan #E32).
 * See change: externalize-flows-and-subagents (C5).
 */
import { describe, expect, it } from "vitest";
import {
  getPromptComponentInfo,
  isWidgetBarPrompt,
  registerPromptComponent,
} from "../prompt-component-registry.js";

describe("prompt component registry (E32)", () => {
  it("pre-registers generic-dialog only; architect-prompt falls back to the generic dialog", () => {
    expect(getPromptComponentInfo("generic-dialog").placement).toBe("inline");
    expect(getPromptComponentInfo("architect-prompt").type).toBe("generic-dialog");
    expect(isWidgetBarPrompt("architect-prompt")).toBe(false);
  });

  it("a plugin can still register a widget-bar type", () => {
    registerPromptComponent({ type: "x-test-prompt", placement: "widget-bar" });
    expect(isWidgetBarPrompt("x-test-prompt")).toBe(true);
  });
});
