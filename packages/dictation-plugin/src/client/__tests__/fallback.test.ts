/** What happens when an engine fails (test-plan #E10, design D5). See change: add-dictation-plugin. */
import { describe, expect, it } from "vitest";
import { EngineError } from "../../shared/contract.js";
import { DictationController } from "../controller.js";
import type { DictationPlan } from "../dictation.js";
import { FakeEngine, FakeMic, fakeComposer, flush, planOf } from "./fakes.js";

type Kind = "cloud" | "on-device";

async function failing(main: Kind, fallback: Kind | "not-ready" | null) {
  const controller = new DictationController();
  const mic = new FakeMic();
  const engine = new FakeEngine("main", main);
  const other = new FakeEngine("other", fallback === "not-ready" || !fallback ? "on-device" : fallback);
  const composer = fakeComposer();
  controller.attach("a", composer);
  const answer: Awaited<ReturnType<DictationPlan["fallback"]>> = !fallback ? null : fallback === "not-ready" ? { problem: "not-ready", label: "Other" } : { engine: other.run };
  const dictate = async () => {
    controller.start("a", planOf(mic, engine, answer));
    await flush();
    for (let i = 1; i <= 5; i++) mic.frame(i / 10);
    engine.last.say("first words");
    engine.last.fail();
    await flush();
  };
  await dictate();
  return { controller, mic, engine, other, composer, dictate, view: () => controller.view("a") };
}

const FROM_FRAME_1 = [0.1, 0.2, 0.3, 0.4, 0.5];

describe("fallback (#E10)", () => {
  it.each([
    ["cloud", "on-device"],
    ["cloud", "cloud"],
    ["on-device", "on-device"],
  ] as const)("%s to %s: takes over by itself, visibly, from the first frame, while recording goes on", async (main, fallback) => {
    const { controller, mic, other, composer, view } = await failing(main, fallback);
    expect(view()).toMatchObject({ phase: "recording", engine: { id: "other" }, switchedFrom: { id: "main" }, notices: ["switched"] });
    mic.frame(0.6);
    expect(other.last.frames).toEqual([...FROM_FRAME_1, 0.6]);
    other.last.say("everything again");
    controller.stop("a");
    await flush();
    expect(composer.draft).toBe("everything again");
  });

  it("on-device to cloud: asks first, sends nothing until yes, and asks again next time", async () => {
    const { controller, mic, other, composer, dictate, view } = await failing("on-device", "cloud");
    expect(view()).toMatchObject({ phase: "ask-cloud", fallbackLabel: "Other", text: "first words" });
    expect(mic.held).toBe(0);
    expect(other.runs).toHaveLength(0);
    other.autoFinish = false;
    controller.answerCloud("a", true);
    await flush();
    expect(other.last.frames).toEqual(FROM_FRAME_1);
    other.last.say("first words, again");
    other.last.finish();
    await flush();
    expect(composer.draft).toBe("first words, again");
    expect(view()?.phase).toBe("done");

    await dictate();
    expect(view()?.phase).toBe("ask-cloud");
    expect(other.runs).toHaveLength(1);
  });

  it("declining the cloud leaves the other choices and the recording", async () => {
    const { controller, engine, other, composer, view } = await failing("on-device", "cloud");
    controller.answerCloud("a", false);
    await flush();
    expect(view()).toMatchObject({ phase: "failed", text: "first words" });
    expect(other.runs).toHaveLength(0);
    controller.retry("a");
    await flush();
    expect(engine.runs).toHaveLength(2);
    expect(engine.last.frames).toEqual(FROM_FRAME_1);
    expect(composer.changes).toBe(0);
  });

  it.each([
    [null, {}],
    ["not-ready", { fallbackProblem: "not-ready", fallbackLabel: "Other" }],
  ] as const)("fallback %s: retry, insert or discard", async (fallback, shown) => {
    const first = await failing("cloud", fallback);
    expect(first.view()).toMatchObject({ phase: "failed", failure: "network", text: "first words", ...shown });
    expect(first.mic.held).toBe(0);
    first.controller.insert("a");
    expect(first.composer.draft).toBe("first words");
    expect(first.view()).toBeNull();

    const second = await failing("cloud", fallback);
    second.controller.cancel("a");
    expect(second.view()).toBeNull();
    expect(second.composer.changes).toBe(0);

    const third = await failing("cloud", fallback);
    third.controller.retry("a");
    await flush();
    expect(third.engine.last.frames).toEqual(FROM_FRAME_1);
  });

  it("a retry that fails at once keeps the text of the first attempt", async () => {
    const { controller, engine, view } = await failing("cloud", null);
    engine.openError = new EngineError("auth");
    controller.retry("a");
    await flush();
    expect(view()).toMatchObject({ phase: "failed", failure: "auth", text: "first words" });
  });

  it("a fallback that fails too is not followed by another", async () => {
    const { other, view } = await failing("cloud", "on-device");
    other.last.fail("internal");
    await flush();
    expect(view()).toMatchObject({ phase: "failed", failure: "internal", engine: { id: "other" } });
  });

  it("an error while finishing follows the same rules", async () => {
    const controller = new DictationController();
    const mic = new FakeMic();
    const engine = new FakeEngine("main", "cloud");
    const other = new FakeEngine("other", "on-device");
    engine.autoFinish = false;
    const composer = fakeComposer();
    controller.attach("a", composer);
    controller.start("a", planOf(mic, engine, { engine: other.run }));
    await flush();
    mic.frame(0.1);
    controller.stop("a");
    await flush();
    engine.last.fail();
    await flush();
    expect(other.last.frames).toEqual([0.1]);
    expect(controller.view("a")?.phase).toBe("done");
  });

  it("a fallback that hears nothing does not erase what was recognised before", async () => {
    const { controller, composer, view } = await failing("cloud", "on-device");
    controller.stop("a");
    await flush();
    expect(view()).toMatchObject({ phase: "offered", text: "first words", notices: ["switched", "nothing-heard"] });
    expect(composer.changes).toBe(0);
    controller.insert("a");
    expect(composer.draft).toBe("first words");
  });
});
