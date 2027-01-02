/** Dictation flow and ownership (test-plan #E7, #E8, #E9, #F3, #F4). See change: add-dictation-plugin. */
import { afterEach, describe, expect, it } from "vitest";
import { DictationController, stopWhenHidden } from "../controller.js";
import { FakeEngine, FakeMic, fakeComposer, flush, planOf } from "./fakes.js";

function setup(text = "") {
  const controller = new DictationController();
  const mic = new FakeMic();
  const engine = new FakeEngine("cloudy", "cloud");
  const composer = fakeComposer(text);
  const detach = controller.attach("a", composer);
  const start = async (key = "a") => {
    controller.start(key, planOf(mic, engine));
    await flush();
  };
  const phase = (key = "a") => controller.view(key)?.phase;
  return { controller, mic, engine, composer, detach, start, phase };
}

describe("recording", () => {
  it("is honest about its state, and the engine gets every frame once although it opened late (#E8)", async () => {
    const { controller, mic, engine, start, phase } = setup();
    mic.openNow = false;
    engine.openNow = false;
    await start();
    expect(phase()).toBe("starting");
    mic.allow();
    await flush();
    expect(phase()).toBe("recording");
    for (let i = 1; i <= 20; i++) mic.frame(i / 100);
    expect(engine.runs).toHaveLength(0);
    engine.connect();
    await flush();
    mic.frame(0.21);
    mic.frame(0.22);
    expect(engine.last.frames).toEqual(Array.from({ length: 22 }, (_, i) => (i + 1) / 100));
    expect(controller.view("a")?.seconds).toBeCloseTo(2.2);
  });

  it("warns in the last 30 s and stops at 10 minutes, inserting the text (#E7)", async () => {
    const { controller, mic, engine, composer, start, phase } = setup();
    await start();
    mic.speak(569);
    expect(controller.view("a")?.endingSoon).toBe(false);
    mic.speak(1);
    expect(controller.view("a")?.endingSoon).toBe(true);
    engine.last.say("all of it");
    mic.speak(29);
    expect(phase()).toBe("recording");
    expect(mic.held).toBe(1);
    mic.speak(1);
    expect(mic.held).toBe(0);
    await flush();
    expect(composer.draft).toBe("all of it");
    expect(controller.view("a")).toMatchObject({ phase: "done", notices: ["limit"] });
    expect(engine.last.samples).toBe(600 * 16_000);
  });

  it("says when nothing is heard for 5 s, and stops saying so once there is sound", async () => {
    const { controller, mic, start } = setup();
    await start();
    mic.speak(4, 0);
    expect(controller.view("a")?.silent).toBe(false);
    mic.speak(1, 0);
    expect(controller.view("a")).toMatchObject({ silent: true, device: "Test Mic" });
    mic.speak(1);
    expect(controller.view("a")?.silent).toBe(false);
    mic.speak(10, 0);
    expect(controller.view("a")?.silent).toBe(false);
  });

  it("a lost device keeps what was captured", async () => {
    const { controller, mic, engine, composer, start } = setup();
    await start();
    mic.speak(2);
    engine.last.say("half a");
    mic.lose();
    await flush();
    expect(composer.draft).toBe("half a");
    expect(controller.view("a")?.notices).toEqual(["device-lost"]);
  });

  it("a refused microphone asks no engine and shows why", async () => {
    const { controller, mic, engine, start } = setup();
    mic.error = "permission-denied";
    await start();
    expect(controller.view("a")).toMatchObject({ phase: "mic-failed", micError: "permission-denied" });
    expect(engine.runs).toHaveLength(0);
  });

  it("stopping or cancelling before the microphone opened leaves nothing behind", async () => {
    const { controller, mic, engine, start } = setup();
    mic.openNow = false;
    await start();
    controller.stop("a");
    expect(controller.view("a")).toBeNull();
    mic.allow();
    await flush();
    expect(mic.held).toBe(0);
    expect(engine.runs).toHaveLength(0);
  });
});

describe("text", () => {
  it("touches the draft once, on stop (#F4)", async () => {
    const { controller, mic, engine, composer, start, phase } = setup();
    await start();
    mic.speak(1);
    engine.last.partial("run");
    composer.draft = "abc";
    engine.last.say("run the");
    engine.last.partial("te");
    engine.last.say("tests");
    engine.last.partial("");
    expect(composer.draft).toBe("abc");
    controller.stop("a");
    await flush();
    expect(composer.draft).toBe("abc run the tests");
    expect(composer.changes).toBe(1);
    expect(phase()).toBe("done");
  });

  it("includes the live text and says so when the engine could not finish", async () => {
    const { controller, mic, engine, composer, start } = setup();
    engine.autoFinish = false;
    await start();
    mic.speak(1);
    engine.last.say("run the");
    engine.last.partial("tests");
    controller.stop("a");
    await flush();
    expect(composer.draft).toBe("");
    engine.last.finish(false);
    await flush();
    expect(composer.draft).toBe("run the tests");
    expect(controller.view("a")?.notices).toEqual(["incomplete"]);
  });

  it("silence changes nothing and says so", async () => {
    const { controller, mic, composer, start } = setup("draft");
    await start();
    mic.speak(1);
    controller.stop("a");
    await flush();
    expect(composer).toMatchObject({ draft: "draft", changes: 0 });
    expect(controller.view("a")).toMatchObject({ phase: "done", notices: ["nothing-heard"] });
  });

  it("cancel drops everything in every state", async () => {
    for (const reach of ["recording", "finishing"] as const) {
      const { controller, mic, engine, composer, start, phase } = setup("draft");
      engine.autoFinish = false;
      await start();
      mic.speak(1);
      engine.last.say("secret");
      if (reach === "finishing") controller.stop("a");
      await flush();
      expect(phase()).toBe(reach);
      controller.cancel("a");
      engine.last.finish();
      await flush();
      expect(controller.view("a")).toBeNull();
      expect(engine.last.signal.aborted).toBe(true);
      expect(composer.draft).toBe("draft");
      expect(mic.held).toBe(0);
    }
  });
});

describe("one microphone per page (#E9)", () => {
  it("starting in B ends A's capture first; A's text still arrives in A only", async () => {
    const { controller, mic, engine, composer, start, phase } = setup();
    engine.autoFinish = false;
    const b = fakeComposer();
    controller.attach("b", b);
    await start("a");
    mic.speak(1);
    const runA = engine.last;
    controller.start("b", planOf(mic, engine));
    await flush();
    expect(mic.log).toEqual(["open", "release", "open"]);
    expect(phase("a")).toBe("finishing");
    expect(phase("b")).toBe("recording");
    mic.speak(1);
    runA.say("for a");
    runA.finish();
    await flush();
    expect(composer.draft).toBe("for a");
    expect(b.draft).toBe("");
    expect(phase("b")).toBe("recording");
  });
});

describe("finished text is not lost (#F3)", () => {
  it.each(["recording", "finishing"])("switching away while %s: capture ends, B is untouched, A offers the text", async (state) => {
    const { controller, mic, engine, composer, detach, start } = setup("draft a");
    engine.autoFinish = false;
    await start();
    mic.speak(1);
    if (state === "finishing") controller.stop("a");
    detach();
    const b = fakeComposer("draft b");
    controller.attach("b", b);
    await flush();
    expect(mic.held).toBe(0);
    engine.last.say("for a");
    engine.last.finish();
    await flush();
    expect(b).toMatchObject({ draft: "draft b", changes: 0 });
    expect(controller.view("a")).toMatchObject({ phase: "offered", text: "for a" });

    const again = fakeComposer("draft a");
    controller.attach("a", again);
    expect(again.changes).toBe(0);
    expect(controller.start("a", planOf(mic, engine))).toBe(false);
    controller.insert("a");
    expect(again.draft).toBe("draft a for a");
    expect(controller.view("a")).toBeNull();
    expect(composer.changes).toBe(0);
  });

  it("coming back before the text is ready still offers it instead of changing the draft", async () => {
    const { controller, mic, engine, detach, start, phase } = setup();
    engine.autoFinish = false;
    await start();
    mic.speak(1);
    detach();
    const again = fakeComposer();
    controller.attach("a", again);
    await flush();
    engine.last.say("late");
    engine.last.finish();
    await flush();
    expect(phase()).toBe("offered");
    expect(again.changes).toBe(0);
  });

  let unlisten = () => {};
  afterEach(() => unlisten());

  it("hiding the page ends the recording and inserts the recognised part", async () => {
    const { controller, mic, engine, composer, start } = setup();
    const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
    unlisten = stopWhenHidden(controller, doc as unknown as Document);
    await start();
    mic.speak(1);
    engine.last.say("before the lock");
    doc.visibilityState = "hidden";
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(mic.held).toBe(0);
    await flush();
    expect(composer.draft).toBe("before the lock");
  });
});
