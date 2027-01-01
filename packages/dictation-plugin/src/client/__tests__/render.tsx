/** Mounts the plugin's components inside the real plugin runtime. See change: add-dictation-plugin. */
import {
  applyPluginConfigUpdate,
  CurrentPluginLayer,
  createSlotRegistry,
  PluginContextProvider,
  type RegisteredSource,
  SettingsDraftProvider,
  type SettingsDraftRegistry,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { ComposerKeyEvent, ComposerToolbarHandle } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import { act, render } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { type Mock, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import type { EngineStatus } from "../../shared/contract.js";
import { resetStatesForTests } from "../api.js";
import { DictationSettings } from "../DictationSettings.js";
import type { ClientEngine } from "../engines/index.js";
import { MicControl } from "../MicControl.js";
import { type FakeEngine, type FakeMic, flush } from "./fakes.js";

export interface Request {
  method: string;
  path: string;
  body: unknown;
}

/** The dashboard server, as far as this plugin asks it. */
export function stubServer(engines: Record<string, EngineStatus> | { http: number }) {
  const requests: Request[] = [];
  resetStatesForTests();
  const server = {
    requests,
    engines,
    answer: (_request: Request): { status: number; body: unknown } | undefined => undefined,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const request = { method: init?.method ?? "GET", path: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined };
      requests.push(request);
      const own = server.answer(request);
      if (own) return Response.json(own.body, { status: own.status });
      if (request.path.includes("/status")) {
        if ("http" in server.engines) return Response.json({ error: "x" }, { status: Number(server.engines.http) });
        return Response.json({ engines: server.engines });
      }
      return Response.json({ ok: true });
    }),
  );
  return server;
}

export const setConfig = (config: Record<string, unknown>) => act(() => applyPluginConfigUpdate({ type: "plugin_config_update", id: "dictation", config }));

const registry = createSlotRegistry();
function Runtime({ children }: { children: ReactNode }) {
  const [{ hook }] = useState(() => memoryLocation({ path: "/" }));
  return (
    <Router hook={hook}>
      <PluginContextProvider registry={registry} sessions={[{ id: "s1", cwd: "/work/shop", gitBranch: "fix/one\ntwo" } as never]} send={vi.fn()}>
        <CurrentPluginLayer pluginId="dictation">{children}</CurrentPluginLayer>
      </PluginContextProvider>
    </Router>
  );
}

export const asEngine = (e: FakeEngine): ClientEngine => ({ descriptor: e.descriptor, client: e.client });

/** A textarea, the mic and the region above, wired as the real composer does. */
export async function renderMic(mic: FakeMic, engines: readonly FakeEngine[], { composerKey = "s1" } = {}) {
  const list = engines.map(asEngine);
  const sources = [mic];
  const onAbort: Mock<() => void> = vi.fn();
  const composer: ComposerToolbarHandle & { draft: string; handler: ((e: ComposerKeyEvent) => boolean) | null } = {
    draft: "draft",
    insertAtCursor(text: string) {
      composer.draft += ` ${text}`;
      return true;
    },
    snapshot: () => ({ text: composer.draft, caret: null }),
    restore: () => {},
    submit: vi.fn<() => void>(),
    handler: null,
    onKey(handler) {
      composer.handler = handler;
      return () => {};
    },
  };
  function Composer() {
    const [region, setRegion] = useState<HTMLElement | null>(null);
    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: stands for the page's own Esc handler
      <div onKeyDown={(e) => e.key === "Escape" && onAbort()}>
        <div ref={setRegion} data-testid="region" />
        <button type="button" data-testid="chat">
          chat
        </button>
        <textarea
          onKeyDown={(e) => {
            const { key, code, ctrlKey, metaKey, altKey, shiftKey, repeat } = e;
            if (!composer.handler?.({ key, code, ctrlKey, metaKey, altKey, shiftKey, repeat, isComposing: false })) return;
            e.preventDefault();
            e.stopPropagation();
          }}
        />
        <MicControl composerKey={composerKey} sessionId={composerKey} composer={composer} draft="" aboveComposer={region} engines={list} sources={sources} />
      </div>
    );
  }
  const view = render(
    <Runtime>
      <Composer />
    </Runtime>,
  );
  await settle();
  return { ...view, composer, onAbort };
}

export async function renderSettings(engines: readonly FakeEngine[]) {
  const sources = new Map<string, RegisteredSource>();
  const drafts: SettingsDraftRegistry = { upsert: (id, s) => void sources.set(id, s), remove: (id) => void sources.delete(id) };
  const list = engines.map(asEngine);
  const view = render(
    <SettingsDraftProvider registry={drafts}>
      <Runtime>
        <DictationSettings engines={list} />
      </Runtime>
    </SettingsDraftProvider>,
  );
  await settle();
  return { ...view, source: () => sources.get("plugin:dictation")! };
}

/** Let promises of effects and fetches run. */
export const settle = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) await flush();
  });
