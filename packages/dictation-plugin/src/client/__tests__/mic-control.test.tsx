/** The mic control and its strip (test-plan #E17, #E18; task 7.1, 7.2). See change: add-dictation-plugin. */
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineStatus } from "../../shared/contract.js";
import { controller } from "../controller.js";
import { FakeEngine, FakeMic, flush, ready } from "./fakes.js";
import { renderMic, setConfig, settle, stubServer } from "./render.js";

let mic: FakeMic;
let engine: FakeEngine;
beforeEach(() => {
  localStorage.clear();
  mic = new FakeMic();
  engine = new FakeEngine("cloudy", "cloud");
  setConfig({ language: "en" });
});
afterEach(() => {
  controller.cancel("s1");
  vi.unstubAllGlobals();
});

const button = () => screen.getByTestId("dictation-mic");
const strip = () => screen.queryByTestId("dictation-strip");
const click = async (el: HTMLElement) => {
  fireEvent.click(el);
  await settle();
};
const mount = (engines = [engine]) => {
  stubServer(Object.fromEntries(engines.map((e) => [e.descriptor.id, ready])));
  return renderMic(mic, engines);
};

describe("dictating", () => {
  it("click, speak, click: live text above, then the draft once, nothing sent", async () => {
    const { composer } = await mount();
    expect(button().dataset.phase).toBe("idle");
    expect(strip()).toBeNull();
    await click(button());
    expect(button().getAttribute("aria-pressed")).toBe("true");
    act(() => {
      mic.speak(1);
      engine.last.say("run the");
      engine.last.partial("tests");
    });
    expect(screen.getByTestId("region").contains(strip())).toBe(true);
    expect(screen.getByTestId("dictation-text").textContent).toBe("run the tests");
    expect(screen.getByTestId("dictation-partial").textContent).toBe(" tests");
    expect(composer.draft).toBe("draft");
    act(() => {
      engine.last.say("tests");
      engine.last.partial("");
    });
    await click(button());
    expect(composer.draft).toBe("draft run the tests");
    expect(composer.submit).not.toHaveBeenCalled();
    expect(strip()).toBeNull();
    expect(screen.getByText("The dictated text was inserted")).toBeTruthy();
  });

  it("the shortcut in the composer starts and stops it", async () => {
    const { composer } = await mount();
    const textarea = screen.getByRole("textbox");
    const press = async (repeat = false) => {
      fireEvent.keyDown(textarea, { key: "m", code: "KeyM", ctrlKey: true, repeat });
      await settle();
    };
    await press();
    expect(button().dataset.phase).toBe("recording");
    await press(true);
    expect(button().dataset.phase).toBe("recording");
    act(() => engine.last.say("hello"));
    await press();
    expect(composer.draft).toBe("draft hello");
  });

  it("names a silent device, a slow engine and the coming limit in words", async () => {
    await mount();
    await click(button());
    act(() => mic.speak(5, 0));
    expect(strip()?.textContent).toContain("No sound from “Test Mic”");
    act(() => {
      mic.speak(1);
      engine.last.emit({ type: "backlog", seconds: 5 });
    });
    expect(strip()?.textContent).not.toContain("slower than your speech");
    act(() => engine.last.emit({ type: "backlog", seconds: 5.1 }));
    expect(strip()?.textContent).toContain("slower than your speech");
    act(() => mic.speak(565));
    expect(strip()?.textContent).toContain("ends at 10 minutes");
  });

  it("shows a refused microphone as such", async () => {
    mic.error = "permission-denied";
    await mount();
    await click(button());
    expect(screen.getByRole("alert").textContent).toContain("Microphone access was denied");
    await click(screen.getByTestId("dictation-close"));
    expect(strip()).toBeNull();
  });

  it("shows a failure with its choices; the mic waits for the decision", async () => {
    const { composer } = await mount();
    await click(button());
    act(() => {
      mic.speak(1);
      engine.last.say("half");
      engine.last.fail("auth");
    });
    await settle();
    expect(screen.getByRole("alert").textContent).toContain("Cloudy did not accept the key");
    expect(button().getAttribute("aria-disabled")).toBe("true");
    await click(screen.getByTestId("dictation-insert"));
    expect(composer.draft).toBe("draft half");
    expect(strip()).toBeNull();
  });

  it("asks before sending a local recording to a cloud engine, naming it", async () => {
    const local = new FakeEngine("local", "on-device");
    setConfig({ language: "en", engine: "local", fallback: "cloudy" });
    await mount([local, engine]);
    await click(button());
    act(() => {
      mic.speak(1);
      local.last.fail("internal");
    });
    await settle();
    expect(strip()?.textContent).toContain("still only on this device. Send it to Cloudy");
    expect(engine.runs).toHaveLength(0);
    await click(screen.getByTestId("dictation-cloud-yes"));
    expect(engine.last.samples).toBe(16_000);
  });
});

describe("Esc (#E17)", () => {
  it.each(["starting", "recording", "finishing"] as const)("while %s: textarea, mic and strip discard; the agent keeps working; elsewhere only Cancel does", async (state) => {
    for (const where of ["textarea", "mic", "strip", "chat"] as const) {
      mic = new FakeMic();
      engine = new FakeEngine("cloudy", "cloud");
      engine.autoFinish = false;
      mic.openNow = state !== "starting";
      const { composer, onAbort, unmount } = await mount();
      await click(button());
      if (state !== "starting") act(() => void (mic.speak(1), engine.last.say("secret")));
      if (state === "finishing") await click(button());
      expect(button().dataset.phase, where).toBe(state);

      const target = { textarea: screen.getByRole("textbox"), mic: button(), strip: screen.getByTestId("dictation-close"), chat: screen.getByTestId("chat") }[where];
      fireEvent.keyDown(target, { key: "Escape", code: "Escape" });
      await settle();
      if (where === "chat") {
        expect(button().dataset.phase).toBe(state);
        expect(onAbort).toHaveBeenCalledTimes(1);
        await click(screen.getByTestId("dictation-close"));
      } else expect(onAbort, where).not.toHaveBeenCalled();
      expect(button().dataset.phase, where).toBe("idle");
      expect(strip()).toBeNull();
      expect(mic.held).toBe(0);
      expect(composer.draft).toBe("draft");
      unmount();
    }
  });

  it("is not taken when no dictation runs", async () => {
    const { onAbort } = await mount();
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape", code: "Escape" });
    expect(onAbort).toHaveBeenCalledTimes(1);
  });
});

describe("unavailable (#E18)", () => {
  const cases: [string, EngineStatus | { http: number }, (() => void) | null, RegExp, boolean][] = [
    ["insecure page", ready, () => void (mic.availability = () => ({ ok: false, reason: "insecure-context" })), /HTTPS or on localhost/, false],
    ["Electron", ready, () => void (mic.availability = () => ({ ok: false, reason: "blocked-by-app" })), /version of the desktop app cannot record/, false],
    ["observe-only device", { http: 403 }, null, /may only watch/, false],
    ["no key", { state: "needs-key" }, null, /Cloudy needs a key/, true],
    ["locked store", { state: "error", reason: "store-locked" }, null, /credential store/, true],
    ["language unsupported", ready, () => setConfig({ language: "cy" }), /does not know Welsh/, true],
    ["not installed", { state: "needs-install" }, null, /not downloaded yet/, true],
    ["download failed", { state: "error", reason: "install-failed" }, null, /could not be downloaded/, true],
    ["server down", { http: 500 }, null, /does not answer/, false],
  ];
  it.each(cases)("%s: visible, disabled, explained; a click starts nothing", async (_name, status, arrange, reason, settingsHelp) => {
    arrange?.();
    stubServer("http" in status ? status : { cloudy: status });
    await renderMic(mic, [engine]);
    expect(button().getAttribute("aria-disabled")).toBe("true");
    expect(button().getAttribute("aria-label")).toMatch(reason);
    await click(button());
    expect(strip()?.textContent).toMatch(reason);
    expect(screen.queryByRole("link", { name: "Dictation settings" }) !== null).toBe(settingsHelp);
    expect(mic.opens).toBe(0);
    expect(engine.runs).toHaveLength(0);
  });

  it("gives a different reason for each case", () => {
    const texts = cases.map(([, , , reason]) => String(reason));
    expect(new Set(texts).size).toBe(texts.length);
  });

  it("an engine that is ready on this device works although the server is gone", async () => {
    const local = new FakeEngine("local", "on-device");
    local.client.readyOffline = async () => true;
    const server = stubServer({ http: 500 });
    await renderMic(mic, [local]);
    expect(button().getAttribute("aria-disabled")).toBeNull();
    server.requests.length = 0;
    await click(button());
    act(() => mic.speak(1));
    await act(flush);
    expect(local.last.samples).toBe(16_000);
    expect(server.requests).toEqual([]);
  });

  it("a key that failed last time may be tried again", async () => {
    stubServer({ cloudy: { state: "error", reason: "key-refused" } });
    await renderMic(mic, [engine]);
    expect(button().getAttribute("aria-disabled")).toBeNull();
  });
});
