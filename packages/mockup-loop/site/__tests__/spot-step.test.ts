// @vitest-environment jsdom
/**
 * L1 — the `spot` act: spotlight + label after the run, gone after a step back (remount);
 * a missing spot target fails the step like any other.
 * See change: add-mock-locate-frame (test-plan E11, E12).
 */
import { describe, expect, it, vi } from "vitest";
import { type Health, type LoopContext, playLoop } from "../pane-runtime.ts";
import { createOverlay, runSteps, type ScriptStep } from "../script.ts";
import { Rewind } from "../step-gate.ts";

// jsdom has no CSS.escape (the runner uses it for test ids).
globalThis.CSS ??= { escape: (v: string) => v } as typeof CSS;

const mount = () => { for (const el of Array.from(document.body.children)) if (el.id === "app") el.remove(); document.body.insertAdjacentHTML("afterbegin", `<div id="app"><button data-testid="a">a</button><div data-testid="b">b</div></div>`); };
const spotEl = () => document.querySelector<HTMLElement>(".mk-spot");

describe("spot act (E11, E12)", () => {
  it("shows a labelled, non-interactive spotlight; a step back removes it (E11)", async () => {
    document.body.innerHTML = "";
    mount();
    const steps: ScriptStep[] = [
      { say: "open", target: "a", act: "click" },
      { say: "question node", target: "b", act: "spot" },
    ];
    const overlay = createOverlay(document);
    let afterRun: HTMLElement | null = null;
    let afterBack: HTMLElement | null | undefined;
    let backs = 0;
    const health: Health = { completed: 0, failed: 0, errors: [] };
    const c: LoopContext = {
      spec: "m/locate/proposed", n: 1, overlay, fast: true, hold: false, stopOnFail: true, health, post: vi.fn(),
      gate: {
        stop: vi.fn(),
        wait: vi.fn(async (k: number) => {
          if (k === 2 && backs === 0) { afterRun = spotEl(); backs++; throw new Rewind(1); }
          if (k === 1 && backs === 1 && afterBack === undefined) afterBack = spotEl();
        }),
      },
      reset: vi.fn(async () => { overlay.clear(); mount(); }),
    };
    expect(await playLoop(document, steps, c)).toEqual({ ok: true });
    expect(afterRun).not.toBeNull();
    expect(afterRun!.textContent).toContain("You are here: question node");
    expect(afterRun!.style.pointerEvents).toBe("none");
    expect(afterBack).toBeNull();
  });

  it("a missing spot target fails the step with its selector (E12)", async () => {
    document.body.innerHTML = "";
    mount();
    const r = await runSteps(document, [
      { say: "open", target: "a", act: "click" },
      { say: "nowhere", target: "#missing", act: "spot", timeout: 200 },
    ], { fast: true });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/^Step 2\/2 "nowhere" failed: .*#missing/);
    expect(spotEl()).toBeNull();
  });
});
