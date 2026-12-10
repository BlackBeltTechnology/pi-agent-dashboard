/** Setup memory store (test-plan #E74, #X12). */
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearSetupMemory, openingStep, readSetupMemory, SETUP_MEMORY_KEY, writeSetupMemory } from "../setup-memory.js";

afterEach(() => {
  vi.unstubAllGlobals();
  clearSetupMemory();
});

describe("setup-memory", () => {
  it("defaults when nothing is stored, round-trips a write", () => {
    expect(readSetupMemory()).toEqual({ dismissed: false, providerSkipped: false, phoneSkipped: false, lastStep: null });
    writeSetupMemory({ dismissed: true, lastStep: "folder" });
    writeSetupMemory({ phoneSkipped: true });
    expect(JSON.parse(localStorage.getItem(SETUP_MEMORY_KEY) as string)).toEqual({ dismissed: true, providerSkipped: false, phoneSkipped: true, lastStep: "folder" });
    expect(readSetupMemory().lastStep).toBe("folder");
    clearSetupMemory();
    expect(readSetupMemory().dismissed).toBe(false);
  });

  it("corrupt JSON reads as defaults", () => {
    localStorage.setItem(SETUP_MEMORY_KEY, "{nope");
    expect(readSetupMemory().dismissed).toBe(false);
    localStorage.setItem(SETUP_MEMORY_KEY, "42");
    expect(readSetupMemory().providerSkipped).toBe(false);
  });

  it("a throwing localStorage never throws and falls back to memory (#X12)", () => {
    const boom = () => { throw new Error("denied"); };
    vi.stubGlobal("localStorage", { getItem: boom, setItem: boom, removeItem: boom });
    expect(() => readSetupMemory()).not.toThrow();
    expect(() => writeSetupMemory({ dismissed: true })).not.toThrow();
    expect(readSetupMemory().dismissed).toBe(true);
    expect(() => clearSetupMemory()).not.toThrow();
    expect(readSetupMemory().dismissed).toBe(false);
  });

  it("a read error keeps later writes in memory: persisted fields are never overwritten with defaults", () => {
    const stored = { dismissed: true, providerSkipped: true, phoneSkipped: false, lastStep: "folder" };
    const real = { value: JSON.stringify(stored) };
    let failReads = true;
    vi.stubGlobal("localStorage", {
      getItem: () => { if (failReads) throw new Error("transient"); return real.value; },
      setItem: (_k: string, v: string) => { real.value = v; },
      removeItem: () => {},
    });
    expect(readSetupMemory().dismissed).toBe(false);
    failReads = false;
    writeSetupMemory({ phoneSkipped: true });
    expect(real.value).toBe(JSON.stringify(stored));
    expect(readSetupMemory().phoneSkipped).toBe(true);
  });

  it("openingStep: skips a skipped provider, honours a later lastStep, done wins", () => {
    const none = { provider: false, model: false, folder: false };
    const mem = { dismissed: false, providerSkipped: false, phoneSkipped: false, lastStep: null };
    expect(openingStep(none, mem)).toBe("welcome");
    expect(openingStep(none, { ...mem, providerSkipped: true })).toBe("folder");
    expect(openingStep({ ...none, provider: true }, { ...mem, providerSkipped: true })).toBe("model");
    expect(openingStep(none, { ...mem, lastStep: "folder" })).toBe("folder");
    expect(openingStep({ provider: true, model: true, folder: false }, { ...mem, lastStep: "provider" })).toBe("folder");
    expect(openingStep({ provider: true, model: true, folder: true }, mem)).toBe("ready");
  });
});
