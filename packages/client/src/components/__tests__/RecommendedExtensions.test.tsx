/**
 * Browse → Recommended: compact section (6 rows, Show all N), once-only rule, bulk install, marks.
 * Rendered through `PackageBrowser` (the Browse host). Hooks that reach the server are mocked.
 * See change: rework-addons-browse-tab (tests 8.11, 8.12; test-plan #E20, #E21).
 */
import type { EnrichedRecommendedExtension } from "@blackbelt-technology/pi-dashboard-shared/recommended-extensions.js";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PackageBrowser } from "../packages/PackageBrowser.js";

interface MockedRecommendedResult {
  recommended: EnrichedRecommendedExtension[];
  isLoading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

const mockRecommended = vi.fn<() => MockedRecommendedResult>();
const installSpy = vi.fn();
const removeSpy = vi.fn();
const statusForSpy = vi.fn<(source: string) => "idle" | "queued" | "running" | "success" | "error">();
let searchPackages: any[] = [];
let searchQuery = "";

vi.mock("../../hooks/useRecommendedExtensions.js", () => ({
  useRecommendedExtensions: () => mockRecommended(),
}));
vi.mock("../../hooks/usePackageOperations.js", () => ({
  usePackageOperations: () => ({
    operation: { operationId: null, status: "idle", message: "", source: "" },
    install: installSpy,
    remove: removeSpy,
    update: vi.fn(),
    cancel: vi.fn(),
    statusFor: (s: string) => statusForSpy(s),
    messageFor: () => "",
    queueDepth: 0,
    runningSource: null,
    drainNotice: null,
    handleMessage: () => {},
    clearOperation: () => {},
  }),
}));
vi.mock("../../hooks/usePackageSearch.js", () => ({
  usePackageSearch: () => ({
    query: searchQuery,
    setQuery: () => {},
    typeFilter: null,
    setTypeFilter: () => {},
    packages: searchPackages,
    isLoading: false,
    error: null,
  }),
}));
vi.mock("../../hooks/useInstalledPackages.js", () => ({
  useInstalledPackages: () => ({ packages: [], refresh: vi.fn() }),
}));

function makeEntry(overrides: Partial<EnrichedRecommendedExtension>): EnrichedRecommendedExtension {
  return {
    id: "example-required-ext",
    source: "git@github.com:example/example-required-ext.git",
    displayName: "example-required-ext",
    fallbackDescription: "fallback",
    status: "required",
    unlocks: [],
    description: "desc",
    version: "1.0.0",
    activeInPi: false,
    installed: { scope: null },
    ...overrides,
  } as EnrichedRecommendedExtension;
}

const many = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    makeEntry({ id: `ext-${i}`, source: `npm:ext-${i}`, displayName: `ext-${i}`, status: i % 2 ? "optional" : "strongly-suggested" }),
  );

function show(recommended: EnrichedRecommendedExtension[], props: Record<string, unknown> = {}) {
  mockRecommended.mockReturnValue({ recommended, isLoading: false, error: null, refresh: vi.fn() });
  return render(<PackageBrowser scope="global" showInstalledSection={false} {...props} />);
}
const rows = () => document.querySelectorAll('[data-testid^="rec-row-"]');

beforeEach(() => {
  installSpy.mockClear();
  removeSpy.mockClear();
  statusForSpy.mockReset();
  statusForSpy.mockReturnValue("idle");
  searchPackages = [];
  searchQuery = "";
});
afterEach(() => cleanup());

// test-plan #E20
describe("Recommended — compact (6 rows, Show all N)", () => {
  it("0 listable entries → the all-installed line", () => {
    show([makeEntry({ id: "a", source: "npm:a", activeInPi: true, installed: { scope: "global" } })], { hideGlobalInstalledRecommended: true });
    expect(screen.getByTestId("rec-all-installed").textContent).toMatch(/all recommended add-ons are installed/i);
    expect(rows()).toHaveLength(0);
    expect(screen.queryByTestId("rec-show-all")).toBeNull();
  });

  it.each([
    [5, 5, null],
    [6, 6, null],
    [7, 6, "Show all 7"],
    [39, 6, "Show all 39"],
  ])("%i entries → %i rows%s", (count, shown, label) => {
    show(many(count));
    expect(rows()).toHaveLength(shown);
    if (label) expect(screen.getByTestId("rec-show-all").textContent).toContain(label);
    else expect(screen.queryByTestId("rec-show-all")).toBeNull();
  });

  it("Show all reveals every row and puts Install all missing under it", () => {
    show(many(39));
    expect(screen.queryByTestId("rec-install-all-missing")).toBeNull();
    fireEvent.click(screen.getByTestId("rec-show-all"));
    expect(rows()).toHaveLength(39);
    expect(screen.getByTestId("rec-install-all-missing")).toBeTruthy();
  });

  it("Install N suggested queues only the required / suggested missing entries", () => {
    show(many(7));
    const btn = screen.getByTestId("rec-install-suggested");
    expect(btn.textContent).toContain("Install 4 suggested");
    fireEvent.click(btn);
    expect(installSpy.mock.calls.map((c) => c[0])).toEqual(["npm:ext-0", "npm:ext-2", "npm:ext-4", "npm:ext-6"]);
  });
});

describe("Recommended — install all missing", () => {
  it("clicking enqueues every missing entry in manifest order with per-entry scope", () => {
    show([
      makeEntry({ id: "a", source: "src:a", installed: { scope: "global" } as any }),
      makeEntry({ id: "b", source: "src:b", activeInPi: true }),
      makeEntry({ id: "c", source: "src:c", installed: { scope: null } as any }),
    ]);
    fireEvent.click(screen.getByTestId("rec-install-all-missing"));
    expect(installSpy).toHaveBeenCalledTimes(2);
    expect(installSpy.mock.calls[0]).toEqual(["src:a", "global"]);
    expect(installSpy.mock.calls[1]).toEqual(["src:c", undefined]);
  });

  it("is disabled while every missing entry is queued or running", () => {
    statusForSpy.mockImplementation((s) => (s === "src:a" ? "running" : s === "src:c" ? "queued" : "idle"));
    show([
      makeEntry({ id: "a", source: "src:a" }),
      makeEntry({ id: "b", source: "src:b", activeInPi: true }),
      makeEntry({ id: "c", source: "src:c" }),
    ]);
    expect((screen.getByTestId("rec-install-all-missing") as HTMLButtonElement).disabled).toBe(true);
  });

  it("a queued entry reads Queued with a Cancel", () => {
    statusForSpy.mockImplementation((s) => (s === "src:a" ? "queued" : "idle"));
    show([makeEntry({ id: "a", source: "src:a" })]);
    const row = screen.getByTestId("rec-row-a");
    expect(within(row).getByText("Queued")).toBeTruthy();
    expect(within(row).getByTestId("install-action-cancel")).toBeTruthy();
  });
});

describe("Recommended — row content", () => {
  it("renders a skill chip per skillsRegistered entry, none when empty", () => {
    show([
      makeEntry({ id: "docconv", source: "npm:docconv", skillsRegistered: ["document-converter"] }),
      makeEntry({ id: "noskill", source: "npm:noskill" }),
    ]);
    expect(screen.getByTestId("recommended-skills-docconv").textContent).toContain("document-converter");
    expect(screen.queryByTestId("recommended-skills-noskill")).toBeNull();
  });
});

// test-plan #E21 — recommended appears once
describe("Recommended — each add-on appears once (addons-hub)", () => {
  const flows = () => makeEntry({ id: "pi-flows", source: "npm:pi-flows", displayName: "pi-flows", activeInPi: true, installed: { scope: "global" } });
  const simplify = () => makeEntry({ id: "pi-simplify", source: "npm:pi-simplify", displayName: "pi-simplify", activeInPi: true, installed: { scope: "local" } });
  const imageFit = () => makeEntry({ id: "pi-image-fit", source: "npm:pi-image-fit", displayName: "pi-image-fit", installed: { scope: null } });

  it("E21: omits a global active entry, keeps a folder-only install (with its scope) and a missing one", () => {
    show([flows(), simplify(), imageFit()], { hideGlobalInstalledRecommended: true });
    expect(screen.queryByTestId("rec-row-pi-flows")).toBeNull();
    expect(within(screen.getByTestId("rec-row-pi-simplify")).getByText("Local")).toBeTruthy();
    expect(screen.getByTestId("rec-install-pi-image-fit")).toBeTruthy();
  });

  it("E21: a hub-off entry gets no row; an on-disk-inactive one keeps Activate; Install all missing skips the hub-off one", () => {
    const off = makeEntry({ id: "hub-off", source: "npm:hub-off", displayName: "hub-off", installed: { scope: "global" } as any });
    const inactive = makeEntry({ id: "inactive", source: "npm:inactive", displayName: "inactive", installed: { scope: "global" } as any });
    show([off, inactive, imageFit()], { hideGlobalInstalledRecommended: true, hubOffSources: ["npm:hub-off"] });
    expect(screen.queryByTestId("rec-row-hub-off")).toBeNull();
    expect(screen.getByTestId("rec-activate-inactive").textContent).toMatch(/Activate/);
    fireEvent.click(screen.getByTestId("rec-install-all-missing"));
    expect(installSpy.mock.calls.map((c) => c[0])).toEqual(["npm:inactive", "npm:pi-image-fit"]);
  });

  it("E21: searching `flows` shows pi-flows with its Installed mark", () => {
    searchQuery = "flows";
    show([flows(), simplify()], { hideGlobalInstalledRecommended: true });
    const row = screen.getByTestId("rec-row-pi-flows");
    expect(row.getAttribute("data-state")).toBe("done");
    expect(within(row).getByText("Installed")).toBeTruthy();
    expect(screen.queryByTestId("rec-row-pi-simplify")).toBeNull();
  });
});
