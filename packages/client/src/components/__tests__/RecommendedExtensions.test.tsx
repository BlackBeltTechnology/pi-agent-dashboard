/**
 * Browse → Recommended: compact section (6 rows, Show all N), once-only rule, bulk install, marks.
 * Rendered through `PackageBrowser` (the Browse host). Hooks that reach the server are mocked.
 * See change: rework-addons-browse-tab (tests 8.11, 8.12; test-plan #E20, #E21).
 * See change: fix-addons-browse-schema-drift (Install menu, neutral Show all; test-plan #1-#6).
 */
import type { EnrichedRecommendedExtension } from "@blackbelt-technology/pi-dashboard-shared/recommended-extensions.js";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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

  it("Show all reveals every row", () => {
    show(many(39));
    fireEvent.click(screen.getByTestId("rec-show-all"));
    expect(rows()).toHaveLength(39);
  });

  it("Show all is a neutral disclosure, not an accent link", () => {
    show(many(7));
    const btn = screen.getByTestId("rec-show-all");
    expect(btn.className).toContain("text-[var(--text-primary)]");
    expect(btn.className).not.toContain("--accent-text");
    expect(btn.querySelector("svg")?.getAttribute("class") ?? "").toContain("text-[var(--text-secondary)]");
  });
});

// fix-addons-browse-schema-drift: one [Install ▾] menu (suggested / all missing).
const trigger = () => screen.getByRole("button", { name: "Install" });
const openMenu = () => fireEvent.click(trigger());
const item = (which: "suggested" | "all-missing") =>
  screen.getByRole("menuitem", { name: which === "suggested" ? /^Install suggested/ : /^Install all missing/ });
/** 5 strongly-suggested (3 inactive) + 10 inactive optional. */
const mixed = (globalIdx?: number) => [
  ...Array.from({ length: 5 }, (_, i) =>
    makeEntry({ id: `s-${i}`, source: `npm:s-${i}`, displayName: `s-${i}`, status: "strongly-suggested", activeInPi: i >= 3, installed: { scope: i >= 3 ? "global" : null } as any }),
  ),
  ...Array.from({ length: 10 }, (_, i) =>
    makeEntry({ id: `o-${i}`, source: `npm:o-${i}`, displayName: `o-${i}`, status: "optional", installed: { scope: i === globalIdx ? "global" : null } as any }),
  ),
];

describe("Recommended — Install menu", () => {
  it("#1 opens with Install suggested (3) and Install all missing (13)", () => {
    show(mixed());
    expect(trigger().getAttribute("aria-haspopup")).toBe("menu");
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    openMenu();
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(item("suggested").getAttribute("role")).toBe("menuitem");
    expect(item("suggested").textContent).toMatch(/Install suggested\s*3/);
    expect(item("all-missing").textContent).toMatch(/Install all missing\s*13/);
  });

  it("#2 queues 3, then 13 in manifest order; a global entry keeps scope global", () => {
    show(mixed(4), { scope: "local", cwd: "/w" });
    openMenu();
    fireEvent.click(item("suggested"));
    expect(installSpy.mock.calls.map((c) => c[0])).toEqual(["npm:s-0", "npm:s-1", "npm:s-2"]);
    expect(screen.queryByRole("menu")).toBeNull();
    installSpy.mockClear();
    openMenu();
    fireEvent.click(item("all-missing"));
    expect(installSpy.mock.calls.map((c) => c[0])).toEqual([
      "npm:s-0", "npm:s-1", "npm:s-2", ...Array.from({ length: 10 }, (_, i) => `npm:o-${i}`),
    ]);
    expect(installSpy.mock.calls.find((c) => c[0] === "npm:o-4")?.[1]).toBe("global");
    expect(installSpy.mock.calls.find((c) => c[0] === "npm:o-3")?.[1]).toBeUndefined();
  });

  it("#3 Install all missing is reachable with the list collapsed", () => {
    show(many(39));
    expect(screen.getByTestId("rec-show-all").getAttribute("aria-expanded")).toBe("false");
    openMenu();
    expect(item("all-missing").textContent).toMatch(/Install all missing\s*39/);
  });

  it("#4a no menu button when every entry is active", () => {
    show([makeEntry({ id: "a", source: "npm:a", activeInPi: true, installed: { scope: "global" } })]);
    expect(screen.queryByTestId("rec-bulk-install")).toBeNull();
  });

  it("#4b menu button shown and no 'N suggested missing' text", () => {
    show(mixed());
    expect(trigger()).toBeTruthy();
    expect(screen.getByTestId("rec-section").textContent).not.toMatch(/suggested missing/i);
    expect(screen.queryByTestId("rec-install-suggested")).toBeNull();
    expect(screen.queryByTestId("rec-install-all-missing")).toBeNull();
  });

  it("#5 Install suggested is aria-disabled with a reason line when all its entries are queued or running", () => {
    statusForSpy.mockImplementation((s) => (s === "npm:s-0" ? "running" : s.startsWith("npm:s-") ? "queued" : "idle"));
    show(mixed());
    openMenu();
    const sug = item("suggested");
    expect(sug.getAttribute("aria-disabled")).toBe("true");
    const reasonId = sug.getAttribute("aria-describedby");
    expect(reasonId).toBeTruthy();
    expect(document.getElementById(reasonId as string)?.textContent).toMatch(/already queued/i);
    fireEvent.click(sug);
    expect(installSpy).not.toHaveBeenCalled();
    expect(item("all-missing").getAttribute("aria-disabled")).not.toBe("true");
  });

  it("Install suggested is aria-disabled ('None missing') when only optional entries are missing", () => {
    show([makeEntry({ id: "o", source: "npm:o", status: "optional" })]);
    openMenu();
    const sug = item("suggested");
    expect(sug.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(sug.getAttribute("aria-describedby") as string)?.textContent).toMatch(/none missing/i);
    expect(item("all-missing").textContent).toMatch(/Install all missing\s*1/);
  });

  it("opening focuses the first item; arrow keys move between items; selecting returns focus to the trigger", () => {
    show(mixed());
    openMenu();
    expect(document.activeElement).toBe(item("suggested"));
    fireEvent.keyDown(item("suggested"), { key: "ArrowDown" });
    expect(document.activeElement).toBe(item("all-missing"));
    fireEvent.keyDown(item("all-missing"), { key: "ArrowDown" });
    expect(document.activeElement).toBe(item("suggested"));
    fireEvent.keyDown(item("suggested"), { key: "ArrowUp" });
    expect(document.activeElement).toBe(item("all-missing"));
    fireEvent.click(item("all-missing"));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it("menu items carry the shared focus ring", () => {
    show(mixed());
    openMenu();
    for (const w of ["suggested", "all-missing"] as const) expect(item(w).className).toContain("focus-ring");
  });

  it("#6 Esc closes and returns focus to the trigger; an outside press closes", () => {
    show(mixed());
    openMenu();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger());
    openMenu();
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("Recommended — install all missing", () => {
  it("enqueues every missing entry in manifest order with per-entry scope", () => {
    show([
      makeEntry({ id: "a", source: "src:a", installed: { scope: "global" } as any }),
      makeEntry({ id: "b", source: "src:b", activeInPi: true }),
      makeEntry({ id: "c", source: "src:c", installed: { scope: null } as any }),
    ]);
    openMenu();
    fireEvent.click(item("all-missing"));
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
    openMenu();
    expect(item("all-missing").getAttribute("aria-disabled")).toBe("true");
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
    openMenu();
    fireEvent.click(item("all-missing"));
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
