/**
 * The setup flow end to end against a fake server (test-plan sf, #AE71-#AE80, #AE81 client side, #AX9, #AX10,
 * #AE130, #AE131). Pairing view, Add provider dialog and folder picker are stubbed; their own suites cover them.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SetupFlow } from "../SetupFlow.js";
import type { SetupStepId } from "../setup-model.js";
import { useSetupState } from "../useSetupState.js";
import { anthropicModels, type FakeServer, fail, installServer, ok, resetSetupEnv, SONNET, setEnv } from "./setup-fixtures.js";

const hooks = vi.hoisted(() => ({ onDone: undefined as undefined | (() => void), lastInitial: undefined as unknown }));
vi.mock("../../Gateway/GatewayPairQR.js", async () => {
  const { createElement } = await import("react");
  return { GatewayPairQR: (p: { httpsOnly?: boolean; showLanPanel?: boolean }) => createElement("div", { "data-testid": "pair-view", "data-https-only": String(!!p.httpsOnly), "data-lan-panel": String(p.showLanPanel !== false) }, "Pair a device view") };
});
vi.mock("../../settings/ProviderAuthSection.js", async () => {
  const { createElement } = await import("react");
  return {
    ProviderAuthSection: ({ addOnly }: { addOnly?: { initial: string | null; onClose: () => void } }) => {
      hooks.lastInitial = addOnly?.initial;
      return createElement("div", { "data-testid": "add-provider-dialog" }, createElement("button", { type: "button", onClick: () => { hooks.onDone?.(); addOnly?.onClose(); } }, "Done"));
    },
  };
});
vi.mock("../../workspace/PinDirectoryDialog.js", async () => {
  const { createElement } = await import("react");
  return { PinDirectoryDialog: ({ onPin, onCancel }: { onPin: (p: string) => void; onCancel: () => void }) => createElement("div", { "data-testid": "pin-dialog" }, createElement("button", { type: "button", onClick: () => onPin("~/code/pi-agent-dashboard") }, "pick folder"), createElement("button", { type: "button", onClick: onCancel }, "cancel")) };
});

const navigate = vi.fn();
function Host({ initialStep }: { initialStep?: SetupStepId }) {
  const state = useSetupState();
  return <SetupFlow state={state} initialStep={initialStep} navigate={navigate} />;
}
let server: FakeServer;
let env: ReturnType<typeof setEnv>;
const open = async (initialStep?: SetupStepId) => {
  render(<Host initialStep={initialStep} />);
  await waitFor(() => expect(screen.queryByText("Loading setup…")).toBeNull());
};
const title = () => screen.getByTestId("setup-indicator-title").textContent;
const click = (id: string) => fireEvent.click(screen.getByTestId(id));
const keyCalls = () => server.calls.filter((c) => c.url === "/api/provider-auth/api-key");

beforeEach(() => {
  navigate.mockReset();
  hooks.onDone = undefined;
  env = setEnv();
  server = installServer();
});
afterEach(() => {
  cleanup();
  resetSetupEnv();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const type = async (value: string) => fireEvent.change(await screen.findByTestId("setup-key"), { target: { value } });
const testAndSave = async () => { click("setup-test"); };

describe("setup flow", () => {
  it("AE71: Step indicator: progressbar named Setup progress, 5 segments, title, saved line", async () => {
    server.status = [{ id: "anthropic", name: "Anthropic", authenticated: true }];
    server.models = anthropicModels();
    await open();
    const bar = screen.getByRole("progressbar", { name: "Setup progress" });
    expect(bar.children).toHaveLength(5);
    expect(title()).toBe("Get started 2 of 3 · Default model");
    expect(screen.getByText("Saved. You can close this page and come back.")).toBeTruthy();
    // Welcome + Connect a model segments done (green), the current one accent.
    expect(bar.children[0].className).toContain("severity-success");
    expect(bar.children[1].className).toContain("severity-success");
    expect(bar.children[2].className).toContain("accent-primary");
  });

  it("AE72: Welcome asks how the dashboard will be used: Only this computer selected + Recommended, same preset copy", async () => {
    await open();
    expect(screen.getByRole("heading", { name: "How will you use pi dashboard?" })).toBeTruthy();
    expect(screen.getByText("You can change this later in Settings.")).toBeTruthy();
    const local = screen.getByTestId("setup-preset-local");
    expect(local.getAttribute("aria-checked")).toBe("true");
    expect(within(local).getByText("Recommended")).toBeTruthy();
    expect(within(local).getByText("Listens on this computer only")).toBeTruthy();
    expect(within(local).getByText("No sign-in needed")).toBeTruthy();
    expect(screen.getByTestId("setup-preset-phone").textContent).toContain("This computer and my phone");
    expect(screen.getByTestId("setup-preset-anywhere").textContent).toContain("From anywhere");
    expect(title()).toBe("Get started · Welcome");
  });

  it("AE70: Welcome Continue without a different preset writes nothing (upgraded install)", async () => {
    server.config.bindHost = "10.0.0.5"; // matches the phone preset reading; nothing picked
    await open();
    fireEvent.click(screen.getByTestId("setup-continue"));
    await waitFor(() => expect(title()).toBe("Get started 1 of 3 · Connect a model"));
    expect(server.calls.filter((c) => c.method === "PUT")).toEqual([]);
  });

  it("AE73: Test & save before a provider counts: disabled while empty, Testing…, then Connected, write only after the test", async () => {
    await open("provider");
    const btn = screen.getByTestId("setup-test") as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(true);
    let release: (v: unknown) => void = () => {};
    server.testReply = () => new Promise((r) => { release = r; });
    await type("sk-ant-api03-demo-key");
    await testAndSave();
    await waitFor(() => expect(screen.getByTestId("setup-test").textContent).toContain("Testing…"));
    expect(keyCalls()).toHaveLength(0);
    await act(async () => release(await ok({ ok: true, status: 200, modelCount: 14, sample: [] })));
    await waitFor(() => expect(screen.getByTestId("setup-test-ok").textContent).toContain("Connected · 14 models available"));
    expect(keyCalls()).toHaveLength(1);
    expect(keyCalls()[0].body).toEqual({ provider: "anthropic-api", key: "sk-ant-api03-demo-key" });
    const order = server.calls.map((c) => c.url);
    expect(order.indexOf("/api/providers/test")).toBeLessThan(order.indexOf("/api/provider-auth/api-key"));
    await waitFor(() => expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(false));
  });

  it("AE74: Stored but untested credential is not done: not tested + Test, no tick; Test succeeds -> counted done", async () => {
    server.status = [{ id: "anthropic", name: "Anthropic", authenticated: true }];
    server.models = []; // the model list does not load on the re-test
    server.refreshModels = () => { server.models = anthropicModels(); };
    await open("provider");
    expect(screen.getByTestId("setup-not-tested")).toBeTruthy();
    expect(screen.queryByTestId("setup-test-ok")).toBeNull();
    expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(true);
    click("setup-retest");
    await waitFor(() => expect(screen.getByTestId("setup-test-ok").textContent).toContain("Connected · 14 models available"));
    expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(false);
  });

  it("AE74: a stored key whose model list loads on load is done", async () => {
    server.status = [{ id: "anthropic", name: "Anthropic", authenticated: true }];
    server.models = anthropicModels();
    await open("provider");
    expect(screen.getByTestId("setup-test-ok").textContent).toContain("Connected · 14 models available");
    expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(false);
  });

  it("AE75: Connect a model can be skipped: Project folder opens, both segments amber and titled skipped", async () => {
    await open("provider");
    click("setup-skip");
    await waitFor(() => expect(title()).toBe("Get started 3 of 3 · Project folder"));
    expect(screen.getByTestId("setup-skipped-provider").getAttribute("title")).toBe("Connect a model: skipped");
    expect(screen.getByTestId("setup-skipped-model").getAttribute("title")).toBe("Default model: skipped");
    expect(screen.getByTestId("setup-skipped-provider").className).toContain("severity-warning");
    expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(true);
  });

  it("E77: a provider skip and a Pair later are remembered: remount opens at folder, bar stays skipped; a done step clears its skip", async () => {
    await open("provider");
    click("setup-skip");
    await waitFor(() => expect(title()).toBe("Get started 3 of 3 · Project folder"));
    cleanup();
    await open();
    expect(title()).toBe("Get started 3 of 3 · Project folder");
    expect(screen.getByTestId("setup-skipped-provider")).toBeTruthy();
    cleanup();
    server.config.bindHost = "0.0.0.0";
    await open("phone");
    click("setup-pair-later");
    await screen.findByTestId("setup-summary");
    cleanup();
    await open();
    expect(title()).toBe("Get started · Ready");
    cleanup();
    // The provider connects: derived state wins and the stored skip is cleared.
    server.status = [{ id: "anthropic", name: "Anthropic", authenticated: true }];
    server.models = anthropicModels();
    await open();
    await waitFor(() => expect(JSON.parse(localStorage.getItem("pi-dashboard.setup.v1") as string).providerSkipped).toBe(false));
  });

  it("AE76: Default model step: picking a model writes config defaultModel and enables Continue", async () => {
    server.status = [{ id: "anthropic", name: "Anthropic", authenticated: true }];
    server.models = anthropicModels();
    await open("model");
    expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByTestId("setup-use-recommended")).toBeNull();
    fireEvent.click(within(screen.getByTestId("setup-model")).getByTestId("model-selector-button"));
    fireEvent.click((await screen.findAllByTestId("model-row")).find((r) => r.textContent?.includes("claude-sonnet-5-5"))!);
    await waitFor(() => expect(screen.getByTestId("setup-model-picked").textContent).toContain("claude-sonnet-5-5 will be used for new sessions."));
    expect(server.calls.find((c) => c.method === "PUT" && c.url === "/api/config")?.body).toEqual({ defaultModel: "anthropic/claude-sonnet-5-5" });
    expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(false);
  });

  it("AE77: Project folder: Continue disabled before Add folder; pins with trust off; no access grant, no trust write", async () => {
    await open("folder");
    expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("setup-add-folder") as HTMLButtonElement).disabled).toBe(true);
    click("setup-choose-folder");
    fireEvent.click(screen.getByText("pick folder"));
    click("setup-add-folder");
    expect(env.pinFolder).toHaveBeenCalledWith("~/code/pi-agent-dashboard", false);
    expect(screen.getByTestId("setup-allowed").textContent).toContain("Added ~/code/pi-agent-dashboard");
    expect(screen.getByTestId("setup-trust-ext").querySelector("[role=switch]")?.getAttribute("aria-checked")).toBe("false");
    expect(server.calls.filter((c) => /grant|trust/i.test(c.url))).toEqual([]);
    expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText("No setup script in this folder, nothing else to approve.")).toBeTruthy();
  });

  it("AE77: turning Trust this folder on goes through the Add folder write path", async () => {
    await open("folder");
    click("setup-choose-folder");
    fireEvent.click(screen.getByText("pick folder"));
    fireEvent.click(screen.getByTestId("setup-trust-ext").querySelector("[role=switch]") as HTMLElement);
    click("setup-add-folder");
    expect(env.pinFolder).toHaveBeenCalledWith("~/code/pi-agent-dashboard", true);
  });

  it("AE77: an already pinned folder or a workspace folder counts: Continue enabled", async () => {
    cleanup();
    env = setEnv({ pinned: ["/work/app"] });
    await open("folder");
    expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(false);
    cleanup();
    env = setEnv({ pinned: [], workspaceFolderCount: 1 });
    await open("folder");
    expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(false);
  });

  it("AE78: Optional phone step renders the Devices pairing view; a newly paired device ticks it", async () => {
    server.config.bindHost = "0.0.0.0";
    server.paired = [{ id: "old", label: "Old laptop", source: "pairing" }];
    await open("phone");
    expect(title()).toBe("Optional · Pair your phone (optional)");
    expect(await screen.findByTestId("pair-view")).toBeTruthy();
    expect(screen.getByTestId("pair-view").getAttribute("data-https-only")).toBe("false");
    expect(screen.queryByText(/Pairing code/)).toBeNull();
    expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(true);
    server.paired = [...server.paired, { id: "dana", label: "Dana's iPhone", source: "pairing" }];
    await waitFor(() => expect(screen.getByTestId("setup-pair-state").textContent).toContain("Dana's iPhone is paired."), { timeout: 4000 });
    // The gate follows the pairing in a passive effect, so it can land a tick after the status text.
    await waitFor(() => expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(false));
  });

  it("AE78: From anywhere pairs through the tunnel link only; tunnel off shows no view and Pair later", async () => {
    server.config.tunnel = { enabled: true };
    server.tunnelActive = true;
    await open("phone");
    expect((await screen.findByTestId("pair-view")).getAttribute("data-https-only")).toBe("true");
    expect(screen.getByTestId("pair-view").getAttribute("data-lan-panel")).toBe("false");
    cleanup();
    server.tunnelActive = false;
    await open("phone");
    expect(screen.queryByTestId("pair-view")).toBeNull();
    expect(await screen.findByTestId("setup-tunnel-needed")).toBeTruthy();
    click("setup-pair-later");
    expect(await screen.findByTestId("setup-ready")).toBeTruthy();
  });

  it("AE78: Pair later goes to Ready with the Phone row unticked and never counted", async () => {
    server.config.bindHost = "0.0.0.0";
    await open("phone");
    expect(screen.getByTestId("setup-pair-later").textContent).toBe("Pair later in Settings › Security & access › Remote access");
    click("setup-pair-later");
    const summary = await screen.findByTestId("setup-summary");
    const phone = within(summary).getByText("Phone (optional)").closest("li") as HTMLElement;
    expect(within(phone).getByText("Optional. Not counted in setup.")).toBeTruthy();
    expect(within(phone).getByTestId("setup-fix-pair")).toBeTruthy();
    expect(title()).toBe("Get started · Ready");
  });

  it("AE79: Ready ticks only verified steps and starts the first session", async () => {
    server.status = [{ id: "anthropic", name: "Anthropic", authenticated: true }];
    server.models = anthropicModels();
    server.config.defaultModel = "anthropic/claude-sonnet-5-5";
    env = setEnv({ pinned: ["~/code/pi-agent-dashboard"] });
    await open("ready");
    expect(screen.getByText("Anthropic connected · 14 models available (tested)")).toBeTruthy();
    expect(screen.getByText("claude-sonnet-5-5 for new sessions")).toBeTruthy();
    expect((screen.getByTestId("setup-start") as HTMLButtonElement).disabled).toBe(false);
    click("setup-start");
    expect(env.startSession).toHaveBeenCalledWith("~/code/pi-agent-dashboard");
    expect(screen.getByRole("heading", { name: "Your first session is starting" })).toBeTruthy();
    expect(screen.getByTestId("setup-started").textContent).toContain("Opening claude-sonnet-5-5 in ~/code/pi-agent-dashboard…");
  });

  it("AE79: no provider -> warning, Start disabled, Connect jumps back; no folder pinned offers Add folder; a workspace folder ticks it", async () => {
    await open("ready");
    expect((screen.getByTestId("setup-start") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Connect a model and add a folder to start a session. Both are one click from here.")).toBeTruthy();
    expect(screen.getByText("Needs a model provider first.")).toBeTruthy();
    expect(screen.getByTestId("setup-fix-add-folder")).toBeTruthy();
    click("setup-fix-connect");
    expect(await screen.findByTestId("setup-provider")).toBeTruthy();
    cleanup();
    server.status = [{ id: "anthropic", name: "Anthropic", authenticated: true }];
    server.models = anthropicModels();
    env = setEnv({ workspaceFolderCount: 1, firstFolder: "/ws/app" });
    await open("ready");
    expect(screen.queryByTestId("setup-fix-add-folder")).toBeNull();
    expect((screen.getByTestId("setup-start") as HTMLButtonElement).disabled).toBe(false);
  });

  it("AE79: a skipped provider reads Skipped and offers Connect", async () => {
    await open("provider");
    click("setup-skip");
    await screen.findByTestId("setup-folder");
    click("setup-not-now");
    await screen.findByTestId("setup-ready");
    expect(screen.getByText("Skipped. pi cannot answer until a provider is connected.")).toBeTruthy();
  });

  it("AE80: Other provider opens the shared Add provider dialog; a provider added through it counts as connected", async () => {
    await open("provider");
    expect(screen.getByTestId("provider-other").textContent).toContain("Groq, Mistral, Bedrock");
    click("provider-other");
    expect(await screen.findByTestId("add-provider-dialog")).toBeTruthy();
    expect(hooks.lastInitial).toBeNull();
    hooks.onDone = () => {
      server.status.push({ id: "groq", name: "Groq", authenticated: true });
      server.models.push(...Array.from({ length: 7 }, (_, i) => ({ provider: "groq", id: `g${i}` })));
    };
    fireEvent.click(screen.getByText("Done"));
    await waitFor(() => expect(screen.getByTestId("setup-test-ok").textContent).toContain("Groq connected · 7 models available"));
    expect(screen.getByTestId("setup-change-other")).toBeTruthy();
    expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(false);
  });

  it("AE183: a rejected key is explained in place; 0 credential writes; editing clears it", async () => {
    server.testReply = () => ok({ ok: false, status: 401, error: "invalid x-api-key" });
    await open("provider");
    await type("sk-ant-wrong");
    await testAndSave();
    expect((await screen.findByTestId("setup-test-error")).textContent).toBe("This key was rejected (401). Check it and try again.");
    expect(keyCalls()).toHaveLength(0);
    expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(true);
    await type("sk-ant-wrong2");
    expect(screen.queryByTestId("setup-test-error")).toBeNull();
    expect(screen.getByTestId("setup-not-tested")).toBeTruthy();
  });

  it("AE184: other failures (server error) show Couldn't reach with Retry; 0 writes; Continue disabled", async () => {
    server.testReply = () => ok({ ok: false, status: 502, error: "bad gateway" });
    await open("provider");
    await type("sk-ant-key");
    await testAndSave();
    const note = await screen.findByTestId("setup-test-unreachable");
    expect(note.textContent).toContain("Couldn't reach Anthropic.");
    expect(within(note).getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(keyCalls()).toHaveLength(0);
    expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(true);
  });

  it("AE184: a test that gets no answer within 15 s gives up", async () => {
    await open("provider");
    await type("sk-ant-key");
    vi.useFakeTimers();
    server.testReply = () => new Promise(() => {}); // never answers; only the abort ends it
    const real = globalThis.fetch as unknown as (u: string, i?: any) => Promise<any>;
    vi.stubGlobal("fetch", vi.fn((u: string, i?: any) => (u.endsWith("/api/providers/test")
      ? new Promise((_, reject) => i?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))
      : real(u, i))));
    fireEvent.click(screen.getByTestId("setup-test"));
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(screen.getByTestId("setup-test-unreachable").textContent).toContain("Couldn't reach Anthropic.");
    expect(keyCalls()).toHaveLength(0);
  });

  it("AE199: From anywhere without sign-in: non-tunnel keys written, tunnel stays off, notice + Set up sign-in, Connect a model opens", async () => {
    await open();
    click("setup-preset-anywhere");
    fireEvent.click(screen.getByTestId("setup-continue"));
    await waitFor(() => expect(title()).toBe("Get started 1 of 3 · Connect a model"));
    const put = server.calls.find((c) => c.method === "PUT" && c.url === "/api/config");
    expect(put?.body.network).toEqual({ trustMode: "pair" });
    expect(put?.body.tunnel).toEqual({ enabled: false });
    expect(server.config.tunnel.enabled).toBe(false);
    expect(screen.getByTestId("setup-tunnel-off").textContent).toContain("Set up sign-in first. It is in Security & access › Remote access.");
    fireEvent.click(screen.getByTestId("setup-open-remote"));
    expect(navigate).toHaveBeenCalledWith("/settings/remote-access");
  });

  it("AE200: bindHost change offers Restart now before Pair your phone; pairing waits for the LAN address", async () => {
    await open();
    click("setup-preset-phone");
    fireEvent.click(screen.getByTestId("setup-continue"));
    await screen.findByTestId("setup-restart");
    expect(server.config.bindHost).toBe("0.0.0.0");
    expect(screen.queryByTestId("setup-continue")).toBeNull();
    // Walk to the phone step through a finished-but-for-phone state.
    server.status = [{ id: "anthropic", name: "Anthropic", authenticated: true }];
    server.models = anthropicModels();
    server.config.defaultModel = "anthropic/claude-sonnet-5-5";
    fireEvent.click(screen.getByTestId("setup-restart"));
    await waitFor(() => expect(server.calls.some((c) => c.url === "/api/restart" && c.method === "POST")).toBe(true));
    await screen.findByTestId("setup-provider");
  });

  it("AE200: the pairing view waits for the restart, then appears once the LAN address answers; From anywhere offers no restart", async () => {
    server.config.bindHost = "0.0.0.0";
    server.reachable = ["http://127.0.0.1:8000"]; // no LAN address yet
    // Reach the phone step with a restart in flight: pick phone from a local config, Restart now, jump ahead.
    server.config.bindHost = "127.0.0.1";
    await open();
    click("setup-preset-phone");
    fireEvent.click(screen.getByTestId("setup-continue"));
    fireEvent.click(await screen.findByTestId("setup-restart"));
    await screen.findByTestId("setup-provider");
    server.status = [{ id: "anthropic", name: "Anthropic", authenticated: true }];
    server.models = anthropicModels();
    server.config.defaultModel = "anthropic/claude-sonnet-5-5";
    env = setEnv({ pinned: ["/p"] });
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTestId("setup-continue")); // provider -> model
    await screen.findByTestId("setup-model");
    fireEvent.click(screen.getByTestId("setup-continue")); // model -> folder
    await screen.findByTestId("setup-folder");
    fireEvent.click(screen.getByTestId("setup-continue")); // folder -> phone
    expect((await screen.findByTestId("setup-restart-wait")).textContent).toContain("Waiting for the restart…");
    expect(screen.queryByTestId("pair-view")).toBeNull();
    server.reachable = ["http://127.0.0.1:8000", "http://192.168.1.20:8000"];
    expect(await screen.findByTestId("pair-view", undefined, { timeout: 5000 })).toBeTruthy();
  });

  it("AE200: From anywhere picked from Only this computer: no Restart now, bindHost stays 127.0.0.1", async () => {
    server.config.auth = { providers: { google: {} } }; // sign-in configured
    await open();
    click("setup-preset-anywhere");
    fireEvent.click(screen.getByTestId("setup-continue"));
    await waitFor(() => expect(title()).toBe("Get started 1 of 3 · Connect a model"));
    expect(screen.queryByTestId("setup-restart")).toBeNull();
    expect(server.config.bindHost).toBe("127.0.0.1");
    expect(server.config.tunnel.enabled).toBe(true);
  });

  it("AE81: client-derived state: a stored but untested credential leaves Get started count without Connect a model", async () => {
    server.status = [{ id: "anthropic", name: "Anthropic", authenticated: true }];
    server.models = [];
    server.config.defaultModel = "anthropic/claude-sonnet-5-5";
    setEnv({ pinned: ["/p"] });
    await open();
    // Default model does not resolve (catalogue empty) and the provider is untested: only Project folder counts.
    expect(title()).toBe("Get started 1 of 3 · Connect a model");
    expect(SONNET.id).toBe("claude-sonnet-5-5");
    expect(fail).toBeTypeOf("function");
  });
});
