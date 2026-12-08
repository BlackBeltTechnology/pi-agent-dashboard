import { describe, expect, it } from "vitest";
import {
  buildStepPlan, defaultModelResolves, indicatorTitle, isSetupFinished, isStepDone, nextSetupStep, parseSetupStep, SETUP_TOTAL, setupDoneCount,
} from "../setup-model.js";

const d = (provider: boolean, model: boolean, folder: boolean) => ({ provider, model, folder });

describe("setup model (pure)", () => {
  it("AE69: Setup steps and order: 5 steps for this computer, 6 with Pair your phone before Ready, Get started total 3", () => {
    expect(buildStepPlan("local")).toEqual(["welcome", "provider", "model", "folder", "ready"]);
    expect(buildStepPlan("phone")).toEqual(["welcome", "provider", "model", "folder", "phone", "ready"]);
    expect(buildStepPlan("anywhere")).toEqual(["welcome", "provider", "model", "folder", "phone", "ready"]);
    expect(SETUP_TOTAL).toBe(3);
  });

  it("AE70: Setup is resumable: nextSetupStep() from live state", () => {
    expect(nextSetupStep(d(false, false, false))).toBe("welcome");
    expect(nextSetupStep(d(true, false, false))).toBe("model");
    expect(nextSetupStep(d(true, true, false))).toBe("folder");
    expect(nextSetupStep(d(true, true, true))).toBe("ready");
    // First counted step not done, wherever the gap is.
    expect(nextSetupStep(d(false, true, false))).toBe("provider");
    expect(nextSetupStep(d(false, false, true))).toBe("provider");
    expect(nextSetupStep(d(true, false, true))).toBe("model");
  });

  it("AE70: isSetupFinished = Connect a model + Default model + Project folder; phone is never an input", () => {
    expect(isSetupFinished(d(true, true, true))).toBe(true);
    expect(isSetupFinished(d(true, true, false))).toBe(false);
    expect(isSetupFinished(d(false, true, true))).toBe(false);
    expect(setupDoneCount(d(true, false, true))).toBe(2);
    // The model takes no phone / Welcome / Ready input: only the three counted keys exist.
    expect(Object.keys(d(true, true, true)).sort()).toEqual(["folder", "model", "provider"]);
  });

  it("AE70: Welcome bar is done once any counted step is; never counted itself", () => {
    expect(isStepDone("welcome", d(false, false, false))).toBe(false);
    expect(isStepDone("welcome", d(true, false, false))).toBe(true);
    expect(isStepDone("phone", d(true, true, true))).toBe(false);
    expect(isStepDone("ready", d(true, true, true))).toBe(false);
  });

  it("AE71: indicator names the step", () => {
    expect(indicatorTitle("model")).toBe("Get started 2 of 3 · Default model");
    expect(indicatorTitle("provider")).toBe("Get started 1 of 3 · Connect a model");
    expect(indicatorTitle("folder")).toBe("Get started 3 of 3 · Project folder");
    expect(indicatorTitle("welcome")).toBe("Get started · Welcome");
    expect(indicatorTitle("ready")).toBe("Get started · Ready");
    expect(indicatorTitle("phone")).toBe("Optional · Pair your phone (optional)");
  });

  it("AE70: a default model counts only when it resolves", () => {
    const models = [{ provider: "anthropic", id: "claude-sonnet-5-5" }];
    expect(defaultModelResolves("anthropic/claude-sonnet-5-5", models)).toBe(true);
    expect(defaultModelResolves("anthropic/gone", models)).toBe(false);
    expect(defaultModelResolves(undefined, models)).toBe(false);
    expect(defaultModelResolves("", models)).toBe(false);
  });

  it("?setup= accepts only known step ids", () => {
    expect(parseSetupStep("model")).toBe("model");
    expect(parseSetupStep("nope")).toBeNull();
    expect(parseSetupStep(null)).toBeNull();
    expect(parseSetupStep("toString")).toBeNull();
  });

  it("AE81: first-run guidance is the dashboard's own derived state: the Electron marker is no input; count excludes Connect a model until tested; k of 3", () => {
    // The only inputs are the three verified steps; a stored-but-untested provider is provider:false.
    const untested = d(false, true, true);
    expect(isSetupFinished(untested)).toBe(false);
    expect(setupDoneCount(untested)).toBe(2);
    expect(SETUP_TOTAL).toBe(3);
    expect(nextSetupStep(untested)).toBe("provider");
  });
});
