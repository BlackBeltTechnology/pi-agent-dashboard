/** Two lists, one set of engines; a new engine needs no change elsewhere (test-plan #E6). See change: add-dictation-plugin. */
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SERVER_ENGINES } from "../../../server/engines/index.js";
import { FakeEngine, FakeMic, ready } from "../../__tests__/fakes.js";
import { renderMic, renderSettings, setConfig, settle, stubServer } from "../../__tests__/render.js";
import { controller } from "../../controller.js";
import { CLIENT_ENGINES } from "../index.js";

/** Ids that are in one list only, or whose half answers to another id. */
function mismatches(client: readonly { descriptor: { id: string }; client: { id: string } }[], server: readonly { descriptor: { id: string } }[]): string[] {
  const c = client.map((e) => e.descriptor.id);
  const s = server.map((e) => e.descriptor.id);
  return [...new Set([...c.filter((id) => !s.includes(id)), ...s.filter((id) => !c.includes(id)), ...client.filter((e) => e.client.id !== e.descriptor.id).map((e) => e.descriptor.id)])];
}

afterEach(() => vi.unstubAllGlobals());

describe("registry (#E6)", () => {
  it("client and server list the same engines in the same order", () => {
    expect(mismatches(CLIENT_ENGINES, SERVER_ENGINES)).toEqual([]);
    expect(CLIENT_ENGINES.map((e) => e.descriptor)).toEqual(SERVER_ENGINES.map((e) => e.descriptor));
  });

  it("an engine in one list only is named", () => {
    const extra = { descriptor: { id: "extra" }, client: { id: "extra" } };
    expect(mismatches([...CLIENT_ENGINES, extra], SERVER_ENGINES)).toEqual(["extra"]);
    expect(mismatches(CLIENT_ENGINES, [...SERVER_ENGINES, extra])).toEqual(["extra"]);
  });

  it("a test engine shows its fields, and its select value reaches `open`", async () => {
    const engine = new FakeEngine("extra", "cloud", {
      settings: [
        { kind: "secret", key: "token", label: "Token" },
        { kind: "select", key: "quality", label: "Quality", options: [{ value: "fast", label: "Fast" }, { value: "best", label: "Best" }] },
        { kind: "text", key: "region", label: "Region" },
      ],
    });
    setConfig({ language: "en", engine: "extra" });
    const server = stubServer({ extra: ready });
    const { source, unmount } = await renderSettings([engine]);
    for (const label of ["Token", "Quality", "Region"]) expect(screen.getByLabelText(label)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Quality"), { target: { value: "best" } });
    await act(async () => void (await source().commit()));
    const saved = server.requests.find((r) => r.path === "/api/config/plugins/dictation")?.body as Record<string, unknown>;
    expect(saved.engines).toEqual({ extra: { quality: "best" } });
    unmount();

    setConfig(saved);
    const mic = new FakeMic();
    await renderMic(mic, [engine]);
    fireEvent.click(screen.getByTestId("dictation-mic"));
    await settle();
    expect(engine.request).toEqual({ languages: ["en"], settings: { quality: "best" } });
    controller.cancel("s1");
  });
});
