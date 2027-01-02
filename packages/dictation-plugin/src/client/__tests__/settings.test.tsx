/** Settings, hints and engine choice (test-plan #E19, #E20; task 7.3). See change: add-dictation-plugin. */
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usableHints } from "../../shared/hints.js";
import { controller } from "../controller.js";
import { FakeEngine, FakeMic, ready } from "./fakes.js";
import { renderMic, renderSettings, setConfig, settle, stubServer } from "./render.js";

let cloud: FakeEngine;
let local: FakeEngine;
beforeEach(() => {
  localStorage.clear();
  cloud = new FakeEngine("cloudy", "cloud", { settings: [{ kind: "secret", key: "apiKey", label: "Cloudy key" }] });
  local = new FakeEngine("local", "on-device", { mixesLanguages: false, assets: { en: [{ name: "m", bytes: 36e6, sha256: "a".repeat(64), url: "https://x.test" }] } });
  setConfig({ language: "en", engine: "local" });
});
afterEach(() => {
  controller.cancel("s1");
  vi.unstubAllGlobals();
});

const field = (id: string) => screen.getByTestId(id) as HTMLInputElement;
const type = (id: string, value: string) => fireEvent.change(field(id), { target: { value } });
const dictate = async (engines = [cloud, local]) => {
  const mic = new FakeMic();
  const view = await renderMic(mic, engines);
  fireEvent.click(screen.getByTestId("dictation-mic"));
  await settle();
  return view;
};

describe("hints (#E19)", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`);

  it.each([
    [99, 99],
    [100, 100],
    [101, 100],
  ])("%i words become %i for the engine", (given, kept) => expect(usableHints(many(given))).toHaveLength(kept));

  it("drops duplicates, control characters and too long terms", () => {
    expect(usableHints(["Ceph", "Ceph", "Mi\u0000n\u001bIO", "a\u202eb", "fix/one\ntwo", "x".repeat(64), "y".repeat(65), " ", undefined])).toEqual(["Ceph", "Mi n IO", "a b", "fix/one two", "x".repeat(64)]);
  });

  it("refuses to save 101 words or a 65-character word, and says why", async () => {
    const server = stubServer({ cloudy: ready, local: ready });
    const { source } = await renderSettings([cloud, local]);
    type("dictation-hints", many(101).join(", "));
    expect(screen.getByTestId("dictation-hints-error").textContent).toContain("101");
    await expect(source().commit()).rejects.toThrow("Fix the invalid fields");
    type("dictation-hints", `Ceph, ${"y".repeat(65)}`);
    expect(screen.getByTestId("dictation-hints-error").textContent).toContain("longer than 64");
    await expect(source().commit()).rejects.toThrow();
    expect(server.requests.some((r) => r.method === "POST")).toBe(false);

    type("dictation-hints", `Ceph, Ceph,\n MinIO, ${"y".repeat(64)}`);
    await act(async () => void (await source().commit()));
    expect(server.requests.find((r) => r.method === "POST")).toMatchObject({ path: "/api/config/plugins/dictation", body: { hints: ["Ceph", "MinIO", "y".repeat(64)] } });
  });

  it("reach the engine with folder and branch, cleaned, only when asked for", async () => {
    stubServer({ cloudy: ready, local: ready });
    setConfig({ language: "en", engine: "cloudy", hints: ["Vitest"], contextHints: true });
    const first = await dictate();
    expect(cloud.hints).toEqual(["Vitest", "shop", "fix/one two"]);
    first.unmount();
    controller.cancel("s1");
    setConfig({ language: "en", engine: "cloudy", hints: ["Vitest"] });
    await dictate();
    expect(cloud.hints).toEqual(["Vitest"]);
  });
});

describe("engine choice (#E20)", () => {
  it.each([
    [{ engine: "cloudy" }, "cloudy"],
    [{ engine: undefined }, "local"],
    [{ engine: "gone" }, "local"],
  ])("default local, device override %j: uses %s and leaves the server's settings alone", async (override, used) => {
    localStorage.setItem("pi-dictation-device", JSON.stringify(override));
    const server = stubServer({ cloudy: ready, local: ready });
    await dictate();
    const [engine, other] = used === "cloudy" ? [cloud, local] : [local, cloud];
    expect(engine.runs).toHaveLength(1);
    expect(other.runs).toHaveLength(0);
    expect(server.requests.some((r) => r.path.startsWith("/api/config"))).toBe(false);
    if (override.engine === "gone") expect(localStorage.getItem("pi-dictation-device")).toBeNull();
  });

  it("a device language applies here only; further languages go to an engine that can mix", async () => {
    setConfig({ language: "en", engine: "cloudy", moreLanguages: ["en"] });
    localStorage.setItem("pi-dictation-device", JSON.stringify({ language: "hu" }));
    stubServer({ cloudy: ready, local: ready });
    await dictate();
    expect(cloud.request).toEqual({ languages: ["hu", "en"], settings: {} });
  });
});

describe("the page", () => {
  it("describes each engine before it is chosen, and saves a choice for this device only in the browser", async () => {
    const server = stubServer({ cloudy: { state: "needs-key" }, local: ready });
    const { source } = await renderSettings([cloud, local]);
    expect(screen.getByTestId("dictation-engine-facts").textContent).toBe("local note 2 languages. One language per dictation.");
    type("dictation-engine", "cloudy");
    expect(screen.getByTestId("dictation-engine-facts").textContent).toBe("cloudy note 2 languages. Can mix languages in one dictation.");
    expect(screen.getByTestId("dictation-engine-state").textContent).toContain("Key needed");
    type("dictation-engine", "local");
    expect(source().isDirty).toBe(false);

    type("dictation-device-engine", "cloudy");
    expect(source().isDirty).toBe(true);
    await act(async () => void (await source().commit()));
    expect(JSON.parse(localStorage.getItem("pi-dictation-device")!)).toEqual({ engine: "cloudy" });
    expect(server.requests.find((r) => r.method === "POST")?.body).toMatchObject({ engine: "local" });
    expect(JSON.stringify(server.requests.find((r) => r.method === "POST")?.body)).not.toContain("device");
  });

  it("sends a new key to the credential route only, and never shows a stored one", async () => {
    setConfig({ language: "en", engine: "cloudy" });
    const server = stubServer({ cloudy: { state: "ready", keySource: "store" }, local: ready });
    const { source, container } = await renderSettings([cloud, local]);
    expect(field("dictation-field-apiKey").value).toBe("");
    expect(container.textContent).toContain("A key is set.");
    type("dictation-field-apiKey", " sk-new ");
    await act(async () => void (await source().commit()));
    expect(server.requests.find((r) => r.method === "PUT")).toEqual({ method: "PUT", path: "/api/plugins/dictation/credential", body: { engine: "cloudy", key: "apiKey", value: "sk-new" } });
    expect(JSON.stringify(server.requests.filter((r) => r.method === "POST"))).not.toContain("sk-new");
    expect(field("dictation-field-apiKey").value).toBe("");
  });

  it("a refused key names operate access and keeps the page unsaved", async () => {
    setConfig({ language: "en", engine: "cloudy" });
    const server = stubServer({ cloudy: { state: "needs-key" }, local: ready });
    server.answer = (r) => (r.method === "PUT" ? { status: 403, body: { error: "operate_required" } } : undefined);
    const { source } = await renderSettings([cloud, local]);
    type("dictation-field-apiKey", "sk-new");
    await act(async () => void (await expect(source().commit()).rejects.toThrow("Could not save")));
    expect(screen.getByTestId("dictation-needs-operate")).toBeTruthy();
    expect(server.requests.some((r) => r.method === "POST")).toBe(false);
    expect(field("dictation-field-apiKey").value).toBe("sk-new");
  });

  it("downloads a model only on request, showing its size first", async () => {
    const server = stubServer({ cloudy: ready, local: { state: "needs-install" } });
    await renderSettings([cloud, local]);
    const button = screen.getByTestId("dictation-download");
    expect(button.textContent).toBe("Download 36 MB");
    expect(server.requests.some((r) => r.path.includes("install"))).toBe(false);
    server.engines = { cloudy: ready, local: { state: "installing" } };
    fireEvent.click(button);
    await settle();
    expect(server.requests.find((r) => r.path.includes("install"))).toMatchObject({ method: "POST", body: { engine: "local", language: "en" } });
    expect(screen.getByTestId("dictation-download").textContent).toBe("Downloading 36 MB…");
  });

  it("a refused download does not load the model later, when somebody else installed it", async () => {
    const server = stubServer({ cloudy: ready, local: { state: "needs-install" } });
    server.answer = (r) => (r.path.includes("install") ? { status: 403, body: { error: "operate_required" } } : undefined);
    const preload = vi.fn(async () => {});
    local.client.preload = preload;
    await renderSettings([cloud, local]);
    fireEvent.click(screen.getByTestId("dictation-download"));
    await settle();
    expect(screen.getByTestId("dictation-needs-operate")).toBeTruthy();
    server.engines = { cloudy: ready, local: ready };
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await settle();
    expect(screen.getByTestId("dictation-load-here")).toBeTruthy();
    expect(preload).not.toHaveBeenCalled();
  });

  it("refuses a shortcut without a modifier", async () => {
    stubServer({ cloudy: ready, local: ready });
    const { source } = await renderSettings([cloud, local]);
    type("dictation-shortcut", "M");
    await expect(source().commit()).rejects.toThrow();
  });
});
