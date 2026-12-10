/**
 * The start page while setup is unfinished (test-plan lpo, #AE74 start-page half, #AF26-#AF30 at L2).
 * The old three-row checklist is retired: the setup flow itself is the start page's content.
 * See change: redesign-settings-ux-and-onboarding (tasks 17.1, 17.3).
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { anthropicModels, type FakeServer, installServer, resetSetupEnv, setEnv } from "../setup/__tests__/setup-fixtures.js";
import { clearSetupMemory } from "../setup/setup-memory.js";
import { LandingPage, resetSetupSkip } from "../shell/LandingPage.js";

vi.mock("../settings/ProviderAuthSection.js", () => ({ ProviderAuthSection: () => null }));
vi.mock("../workspace/PinDirectoryDialog.js", () => ({ PinDirectoryDialog: () => null }));
let phone = false;
vi.mock("../../hooks/useMobile.js", () => ({ useMobile: () => phone }));

function TestRouter({ children, path = "/" }: { children: React.ReactNode; path?: string }) {
  const { hook, searchHook } = memoryLocation({ path: path.split("?")[0], searchPath: path.split("?")[1] ?? "", static: true });
  return <Router hook={hook} searchHook={searchHook}>{children}</Router>;
}

let server: FakeServer;
const navigate = vi.fn();
const renderAt = (path = "/") => render(<TestRouter path={path}><LandingPage navigate={navigate} /></TestRouter>);
const connected = () => {
  server.status = [{ id: "anthropic", name: "Anthropic", authenticated: true }];
  server.models = anthropicModels();
};

beforeEach(() => {
  navigate.mockReset();
  phone = false;
  resetSetupSkip();
  clearSetupMemory();
  setEnv();
  server = installServer();
});
afterEach(() => {
  cleanup();
  resetSetupEnv();
  vi.unstubAllGlobals();
});

describe("LandingPage start page", () => {
  it("AF26: setup unfinished shows the greeting, Skip setup and the Welcome step; no old checklist rows", async () => {
    renderAt();
    expect(await screen.findByTestId("setup-welcome")).toBeTruthy();
    expect(screen.getByText("Welcome to pi-dashboard")).toBeTruthy();
    expect(screen.getByText("A few quick steps to get your first session running.")).toBeTruthy();
    expect(screen.getByTestId("setup-skip-all").textContent).toBe("Skip setup");
    expect(screen.getByTestId("setup-indicator")).toBeTruthy();
    for (const old of ["Connect a model provider", "Needs a model provider", "Needs a project folder"]) expect(screen.queryByText(old)).toBeNull();
    expect(screen.queryByTestId("onboarding-progress")).toBeNull();
  });

  it("AF26: Skip setup is first in the page, above the greeting (phone order)", async () => {
    renderAt();
    await screen.findByTestId("setup-welcome");
    const page = screen.getByTestId("setup-start-page");
    expect(page.firstElementChild?.contains(screen.getByTestId("setup-skip-all"))).toBe(true);
    expect(page.children[1].textContent).toContain("Welcome to pi-dashboard");
  });

  it("AF28: coming back opens the same start page at the next step, earlier bars done, no Continue setup card", async () => {
    connected();
    renderAt();
    await waitFor(() => expect(screen.getByTestId("setup-indicator-title").textContent).toBe("Get started 2 of 3 · Default model"));
    expect(screen.getByText("Welcome to pi-dashboard")).toBeTruthy();
    const bar = screen.getByRole("progressbar", { name: "Setup progress" });
    expect(bar.children[0].className).toContain("severity-success");
    expect(bar.children[1].className).toContain("severity-success");
    expect(screen.queryByText(/Continue setup/)).toBeNull();
  });

  it("AE74: a stored key whose model list does not load is not ticked on the start page", async () => {
    server.status = [{ id: "anthropic", name: "Anthropic", authenticated: true }];
    server.models = [];
    renderAt();
    await waitFor(() => expect(screen.getByTestId("setup-indicator-title").textContent).toBe("Get started · Welcome"));
    fireEvent.click(screen.getByTestId("setup-continue"));
    await screen.findByTestId("setup-provider");
    expect(screen.getByTestId("setup-not-tested")).toBeTruthy();
    expect(screen.getByTestId("setup-retest")).toBeTruthy();
  });

  it("AF27/E75: Skip setup is remembered on this device: a new visit keeps it hidden; /setup and ?setup= still show it; fresh storage shows it", async () => {
    renderAt();
    fireEvent.click(await screen.findByTestId("setup-skip-all"));
    expect(screen.queryByTestId("setup-page")).toBeNull();
    expect(screen.queryByText("Welcome to pi-dashboard")).toBeNull();
    expect(JSON.parse(window.localStorage.getItem("pi-dashboard.setup.v1") as string).dismissed).toBe(true);
    // A reload / new tab (new visit, remount) stays hidden.
    cleanup();
    resetSetupSkip();
    renderAt();
    await waitFor(() => expect(screen.queryByTestId("setup-page")).toBeNull());
    cleanup();
    renderAt("/setup");
    expect(await screen.findByTestId("setup-welcome")).toBeTruthy();
    cleanup();
    renderAt("/?setup=welcome");
    expect(await screen.findByTestId("setup-welcome")).toBeTruthy();
    // Fresh storage shows it again.
    cleanup();
    clearSetupMemory();
    renderAt();
    expect(await screen.findByTestId("setup-welcome")).toBeTruthy();
  });

  it("E76: after a skip, a phone at / does not redirect to /setup on a new visit", async () => {
    phone = true;
    renderAt();
    fireEvent.click(await screen.findByTestId("setup-skip-all"));
    cleanup();
    navigate.mockReset();
    resetSetupSkip();
    renderAt();
    await screen.findByText("Select a session to get started");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("AF29: after Finish the start page shows the normal view without setup content", async () => {
    connected();
    server.config.defaultModel = "anthropic/claude-sonnet-5-5";
    setEnv({ pinned: ["/work/app"] });
    renderAt();
    await screen.findByText("Select a session to get started");
    expect(screen.queryByText("Welcome to pi-dashboard")).toBeNull();
    expect(screen.queryByTestId("setup-indicator")).toBeNull();
    expect(screen.queryByTestId("setup-skip-all")).toBeNull();
  });

  it("finishing a step while the flow is open does not pull the flow away before Ready", async () => {
    connected();
    server.config.defaultModel = "anthropic/claude-sonnet-5-5";
    renderAt();
    await screen.findByTestId("setup-folder");
    setEnv({ pinned: ["/work/app"] }); // the last counted step lands
    await waitFor(() => expect((screen.getByTestId("setup-continue") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTestId("setup-continue"));
    expect(await screen.findByTestId("setup-ready")).toBeTruthy();
  });

  it("17.3: /setup renders the setup even when finished, and ?setup=<step> opens that step", async () => {
    connected();
    server.config.defaultModel = "anthropic/claude-sonnet-5-5";
    setEnv({ pinned: ["/work/app"] });
    renderAt("/setup?setup=model");
    expect(await screen.findByTestId("setup-model")).toBeTruthy();
  });

  it("search links: /?setup=<step> opens that step (preset -> Welcome, unlock -> Welcome), even when finished", async () => {
    connected();
    server.config.defaultModel = "anthropic/claude-sonnet-5-5";
    setEnv({ pinned: ["/work/app"] });
    renderAt("/?setup=folder");
    expect(await screen.findByTestId("setup-folder")).toBeTruthy();
    cleanup();
    renderAt("/?setup=preset");
    expect(await screen.findByTestId("setup-welcome")).toBeTruthy();
    cleanup();
    renderAt("/?setup=unlock");
    expect(await screen.findByTestId("setup-welcome")).toBeTruthy();
  });

  it("without navigation context the original placeholder stays", () => {
    render(<LandingPage />);
    expect(screen.getByText("Select a session to get started")).toBeTruthy();
  });
});

describe("LandingPage on a phone (test-plan #AF30)", () => {
  it("AF30: at / with setup unfinished it moves to /setup (replace) so the setup is the visible panel", async () => {
    phone = true;
    renderAt();
    await screen.findByTestId("setup-welcome");
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/setup", { replace: true }));
  });

  it("AF30: a /?setup=<step> link on a phone also moves to /setup and keeps the step", async () => {
    phone = true;
    renderAt("/?setup=welcome");
    await screen.findByTestId("setup-welcome");
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/setup?setup=welcome", { replace: true }));
  });

  it("AF30: the setup page offers a menu button that opens the list and is not sent back to /setup", async () => {
    phone = true;
    renderAt("/setup");
    await screen.findByTestId("setup-welcome");
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("setup-open-list"));
    expect(navigate).toHaveBeenCalledWith("/");
    cleanup();
    navigate.mockReset();
    renderAt();
    await screen.findByTestId("setup-welcome");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("AF30: a desktop browser does not redirect and shows no menu button", async () => {
    renderAt();
    await screen.findByTestId("setup-welcome");
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.queryByTestId("setup-open-list")).toBeNull();
  });
});
