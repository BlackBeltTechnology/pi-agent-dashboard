import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

interface Step {
  id: string;
  branches?: Record<string, string>;
  on_error?: string;
  max_iterations?: number;
}

const flow = parse(fs.readFileSync(path.resolve(__dirname, "../flow.yaml"), "utf8")) as { steps: Step[] };
const idx = (id: string) => flow.steps.findIndex((s) => s.id === id);
const step = (id: string) => flow.steps[idx(id)];

describe("#E10 gate position keeps the loop caps", () => {
  it("gate sits at index 2 with ok→resolve, no-role→report", () => {
    expect(flow.steps[2].id).toBe("gate");
    expect(step("gate").branches).toEqual({ ok: "resolve", "no-role": "report" });
  });

  it("check.retry and build.fail target gate backwards; caps stay 3", () => {
    expect(step("check").branches?.retry).toBe("gate");
    expect(step("build").branches?.fail).toBe("gate");
    expect(idx("gate")).toBeLessThanOrEqual(idx("check"));
    expect(idx("gate")).toBeLessThanOrEqual(idx("build"));
    expect(step("check").max_iterations).toBe(3);
    expect(step("build").max_iterations).toBe(3);
  });

  it("rebase conflict and error route to gate", () => {
    expect(step("rebase").branches?.conflict).toBe("gate");
    expect(step("rebase").on_error).toBe("gate");
  });
});

describe("#E11 resolve is reachable only through the gate", () => {
  it("the only reference to resolve is gate.branches.ok", () => {
    const refs: string[] = [];
    for (const s of flow.steps) {
      for (const [b, t] of Object.entries(s.branches ?? {})) if (t === "resolve") refs.push(`${s.id}.branches.${b}`);
      if (s.on_error === "resolve") refs.push(`${s.id}.on_error`);
    }
    expect(refs).toEqual(["gate.branches.ok"]);
  });
});
