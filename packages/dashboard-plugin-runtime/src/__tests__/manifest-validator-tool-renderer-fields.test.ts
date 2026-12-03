/**
 * `tool-renderer` claim fields `expandWhileRunning` / `resultPending`
 * (design D5 item 7): validated and carried through; rejected elsewhere.
 *
 * See change: decouple-plugins-from-core (task 4.5).
 */
import { describe, expect, it } from "vitest";
import { ManifestValidationError, validateManifest } from "../manifest-validator.js";

const manifest = (claim: Record<string, unknown>) => ({
  id: "subagents",
  displayName: "Subagents",
  priority: 100,
  // `displayCategory: "agent"` must be declared by the claiming plugin (change: externalize-flows-and-subagents, C3).
  toolCallCategories: [{ id: "agent", label: "Agent", default: true }],
  claims: [{ slot: "tool-renderer", toolName: "Agent", component: "AgentToolRenderer", ...claim }],
});

describe("tool-renderer claim fields", () => {
  it("carries expandWhileRunning:true and resultPending onto the normalized claim", () => {
    const claim = validateManifest(manifest({ expandWhileRunning: true, resultPending: "isAgentResultNotReceived" })).claims[0];
    expect(claim.expandWhileRunning).toBe(true);
    expect(claim.resultPending).toBe("isAgentResultNotReceived");
  });

  it("omits both when absent (no churn for existing claims)", () => {
    const claim = validateManifest(manifest({})).claims[0];
    expect("expandWhileRunning" in claim).toBe(false);
    expect("resultPending" in claim).toBe(false);
  });

  it.each([
    ["expandWhileRunning", "yes"],
    ["resultPending", 7],
  ])("rejects a non-%s value of the wrong type", (field, value) => {
    expect(() => validateManifest(manifest({ [field]: value }))).toThrow(ManifestValidationError);
  });

  it.each(["expandWhileRunning", "resultPending"])("rejects %s on a slot other than tool-renderer, naming plugin and slot", (field) => {
    let err: unknown;
    try {
      validateManifest({
        id: "x",
        displayName: "X",
        priority: 100,
        claims: [{ slot: "settings-section", component: "S", [field]: field === "expandWhileRunning" ? true : "fn" }],
      });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ManifestValidationError);
    expect((err as Error).message).toContain("settings-section");
    expect((err as Error).message).toContain(field);
  });

  // See change: subagent-queue-visibility (design D2).
  it("carries rowStatus / stop / stopLabel onto the normalized claim", () => {
    const claim = validateManifest(manifest({ rowStatus: "rs", stop: "st", stopLabel: "sl" })).claims[0];
    expect(claim).toMatchObject({ rowStatus: "rs", stop: "st", stopLabel: "sl" });
  });

  it.each(["rowStatus", "stop", "stopLabel"])("rejects a non-string %s and %s off tool-renderer", (field) => {
    expect(() => validateManifest(manifest({ [field]: 7 }))).toThrow(ManifestValidationError);
    expect(() =>
      validateManifest({ id: "x", displayName: "X", priority: 100, claims: [{ slot: "settings-section", component: "S", [field]: "fn" }] }),
    ).toThrow(/tool-renderer claims only/);
  });

  // See change: add-agent-control-renderer (test-plan E6).
  it("E6 carries expandWhenComplete onto the normalized claim; rejects a non-string and off-slot use", () => {
    expect(validateManifest(manifest({ expandWhenComplete: "fn" })).claims[0].expandWhenComplete).toBe("fn");
    expect("expandWhenComplete" in validateManifest(manifest({})).claims[0]).toBe(false);
    expect(() => validateManifest(manifest({ expandWhenComplete: 42 }))).toThrow(/expandWhenComplete/);
    expect(() =>
      validateManifest({ id: "x", displayName: "X", priority: 100, claims: [{ slot: "settings-section", component: "P", expandWhenComplete: "fn" }] }),
    ).toThrow(/expandWhenComplete/);
  });

  // test-plan E6. See change: externalize-flows-and-subagents (D3).
  it("E6 accepts a valid summary/icon/displayCategory trio and carries it onto the claim", () => {
    const claim = validateManifest(manifest({ summary: "agentSummary", icon: "M0 0h24v24H0z", displayCategory: "agent" })).claims[0];
    expect(claim).toMatchObject({ summary: "agentSummary", icon: "M0 0h24v24H0z", displayCategory: "agent" });
  });

  it("E6 omits the trio when absent", () => {
    const claim = validateManifest(manifest({})).claims[0];
    for (const f of ["summary", "icon", "displayCategory"]) expect(f in claim).toBe(false);
  });

  it.each(["summary", "icon", "displayCategory"])("E6 rejects %s on a non-tool-renderer claim, naming the field", (field) => {
    expect(() =>
      validateManifest({ id: "x", displayName: "X", priority: 100, claims: [{ slot: "session-card-badge", component: "B", [field]: field === "displayCategory" ? "agent" : "v" }] }),
    ).toThrow(new RegExp(field));
  });

  it("E6 rejects an unknown displayCategory, naming the field", () => {
    expect(() => validateManifest(manifest({ displayCategory: "foo" }))).toThrow(/displayCategory/);
  });

  it.each(["summary", "icon"])("E6 rejects a non-string %s", (field) => {
    expect(() => validateManifest(manifest({ [field]: 7 }))).toThrow(new RegExp(field));
  });
});
