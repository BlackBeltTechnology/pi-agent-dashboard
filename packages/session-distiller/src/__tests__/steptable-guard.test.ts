// Text-free emitter guard (#X4) and pinned serialization / schema completeness (#E18).
import { describe, expect, it } from "vitest";
import { serializeEpisode, serializeStep, TextFreeViolation } from "../steptable-guard.js";
import { EPISODE_FIELDS, type EpisodeRow, STEP_FIELDS, type StepRow } from "../types.js";

const step: StepRow = {
  sessionId: "sess-1", episodeIndex: 0, stepIndex: 3, featureSchemaVersion: 1, tool: "bash", argKind: "bash:test", pathKey: "0123456789abcdef",
  stepsSinceEpisodeStart: 2, priorErrorsInEpisode: 0, repeatPathReadCount: 0, kbBeforeGrep: "n/a", thinkingChars: 12, isTestInvocation: true,
  is_error: false, unpaired: false, errorFieldPresent: true, verdictObservable: true, testVerdict: "green", pipeShape: "none", labelSource: "direct",
  model: "anthropic/claude-opus-5:medium", startedAt: "2026-07-01T10:00:00.000Z", project: "pi-agent-dashboard", harnessArm: "arms.calibration:A+arms:A",
  doctrineEra: "post-pipefail-fix", contextEra: "pre-context-manager", extractorVersion: "1.ab12cd34",
};
const episode: EpisodeRow = {
  sessionId: "sess-1", episodeIndex: 0, featureSchemaVersion: 1, outcome: "red-green", labelSource: "direct", testInvocationCount: 2, stepCount: 9,
  unobservableCount: 0, kbBeforeGrep: "kb-first", maxRepeatPathReadCount: 1, model: "claude-opus-4-8", startedAt: "2026-07-01T10:00:00.000Z",
  project: "pi-agent-dashboard", harnessArm: null, doctrineEra: "pre-pipefail-fix", contextEra: "pre-context-manager", extractorVersion: "1.ab12cd34",
};

describe("#E18 pinned field sets", () => {
  it("serialises exactly the pinned fields in the pinned order", () => {
    expect(Object.keys(JSON.parse(serializeStep(step)))).toEqual([...STEP_FIELDS]);
    expect(Object.keys(JSON.parse(serializeEpisode(episode)))).toEqual([...EPISODE_FIELDS]);
  });
  it("the step schema carries the spec's mandatory columns", () => {
    for (const f of ["errorFieldPresent", "verdictObservable", "labelSource", "extractorVersion", "doctrineEra", "contextEra", "featureSchemaVersion", "kbBeforeGrep", "harnessArm", "unpaired", "is_error"]) {
      expect(STEP_FIELDS as readonly string[]).toContain(f);
    }
  });
  it("key order does not depend on the order the row was built in", () => {
    const shuffled = Object.fromEntries(Object.entries(step).reverse()) as unknown as StepRow;
    expect(serializeStep(shuffled)).toBe(serializeStep(step));
  });
});

describe("#X4 the guard fails loudly and never truncates", () => {
  it("a long non-enum string in any field aborts the row", () => {
    expect(() => serializeStep({ ...step, argKind: "bash:" + "x".repeat(300) })).toThrow(TextFreeViolation);
    expect(() => serializeStep({ ...step, tool: "read the file /Users/robson/secret.txt" })).toThrow(TextFreeViolation);
  });
  it("an absolute path, a command string or a free-form value is outside every closed kind", () => {
    expect(() => serializeStep({ ...step, pathKey: "/Users/robson/a.ts" })).toThrow(TextFreeViolation);
    expect(() => serializeStep({ ...step, model: "/home/x/model" })).toThrow(TextFreeViolation);
    expect(() => serializeStep({ ...step, harnessArm: "npm test && rm -rf" })).toThrow(TextFreeViolation);
    expect(() => serializeEpisode({ ...episode, outcome: "all tests pass" as never })).toThrow(TextFreeViolation);
  });
  it("a missing, unpinned or non-integer field is refused, and the message never echoes the value", () => {
    expect(() => serializeStep({ ...step, stepIndex: 1.5 })).toThrow(TextFreeViolation);
    expect(() => serializeStep({ ...step, extra: "x" } as never)).toThrow(TextFreeViolation);
    const { tool: _tool, ...rest } = step;
    expect(() => serializeStep(rest)).toThrow(TextFreeViolation);
    try {
      serializeStep({ ...step, argKind: "SECRET-sk-abc /Users/x" });
    } catch (e) {
      expect((e as Error).message).not.toContain("SECRET");
    }
  });
});
