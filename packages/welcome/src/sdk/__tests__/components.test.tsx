import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setHomeClient } from "../client";
import { DashLink } from "../DashLink";
import { useAssetUrl, useDashboardLang, useDashboardStatus, useDashboardTheme } from "../hooks";
import { SdkLabelsProvider } from "../labels";
import { MOCK_THEMES, mockStatus } from "../mock-bridge";
import { Pop } from "../Pop";
import { Shot, shotPaths } from "../Shot";
import { defineSpecimen, registerSpecimens, resetSpecimens, Specimen } from "../Specimen";
import { createMemoryStorage, installStorageShim } from "../storage";
import { applyThemeVars } from "../theme";
import { type Harness, installHarness } from "./test-harness";

let h: Harness;
let urls: string[];

beforeEach(() => {
  h = installHarness();
  urls = [];
  vi.stubGlobal("URL", Object.assign(URL, {
    createObjectURL: vi.fn(() => {
      const u = `blob:mock/${urls.length}`;
      urls.push(u);
      return u;
    }),
    revokeObjectURL: vi.fn(),
  }));
});

afterEach(() => {
  setHomeClient(null);
  resetSpecimens();
  vi.unstubAllGlobals();
});

describe("hooks", () => {
  function Probe() {
    const theme = useDashboardTheme();
    const lang = useDashboardLang();
    const status = useDashboardStatus();
    return (
      <p data-testid="probe">
        {theme.mode}|{theme.name}|{lang}|{status ? `p${status.providersConnected}` : "no-status"}
      </p>
    );
  }

  it("expose mode/name/lang/status and re-render on parent messages", () => {
    render(<Probe />);
    expect(screen.getByTestId("probe").textContent).toBe("dark|base|en|no-status");
    h.emit({ type: "theme", payload: MOCK_THEMES.light });
    h.emit({ type: "lang", payload: { lang: "hu" } });
    h.emit({ type: "status", payload: mockStatus(false) });
    expect(screen.getByTestId("probe").textContent).toBe("light|base|hu|p1");
  });

  it("useDashboardTheme applies vars on :root and undoes them on a change", () => {
    render(<Probe />);
    h.emit({ type: "theme", payload: MOCK_THEMES.light });
    const root = document.documentElement;
    expect(root.style.getPropertyValue("--bg-primary")).toBe("#ffffff");
    expect(root.getAttribute("data-theme")).toBe("light");
    h.emit({ type: "theme", payload: { mode: "dark", name: "x", vars: { "--only": "1" } } });
    expect(root.style.getPropertyValue("--bg-primary")).toBe("");
    expect(root.style.getPropertyValue("--only")).toBe("1");
    expect(root.getAttribute("data-theme")).toBe("dark");
  });

  it("applyThemeVars ignores non-custom-property names", () => {
    const el = document.createElement("div");
    const undo = applyThemeVars({ mode: "dark", name: "n", vars: { color: "red", "--a": "1" } }, el);
    expect(el.style.getPropertyValue("--a")).toBe("1");
    expect(el.style.color).toBe("");
    undo();
    expect(el.style.getPropertyValue("--a")).toBe("");
  });
});

describe("<DashLink>", () => {
  it("sends navigate and cancels the default action", () => {
    render(<DashLink to="/settings/providers">Providers</DashLink>);
    const a = screen.getByRole("link", { name: "Providers" });
    expect(a.getAttribute("href")).toBe("/settings/providers");
    const notPrevented = fireEvent.click(a);
    expect(notPrevented).toBe(false);
    expect(h.sent).toEqual([{ type: "navigate", payload: { to: "/settings/providers" } }]);
  });
});

describe("<Pop>", () => {
  it("wires trigger and panel through popovertarget and renders a close control", () => {
    render(
      <SdkLabelsProvider labels={{ shotMissing: String, specimenPlaceholder: String, popClose: "Zárás" }}>
        <Pop trigger="More">details</Pop>
      </SdkLabelsProvider>,
    );
    const panel = document.querySelector("[popover]") as HTMLElement;
    expect(panel.getAttribute("popover")).toBe("auto");
    expect(panel.textContent).toContain("details");
    const [trigger, close] = [screen.getByRole("button", { name: "More", hidden: true }), screen.getByText("Zárás")];
    expect(trigger.getAttribute("popovertarget")).toBe(panel.id);
    expect(close.getAttribute("popovertarget")).toBe(panel.id);
    expect(close.getAttribute("popovertargetaction")).toBe("hide");
  });
});

describe("<Shot>", () => {
  it("builds light/dark paths with an en fallback, dropping invalid ids", () => {
    expect(shotPaths("anatomy", "en", "dark")).toEqual(["shots/en/dark/anatomy.webp"]);
    expect(shotPaths("anatomy", "hu", "light")).toEqual(["shots/hu/light/anatomy.webp", "shots/en/light/anatomy.webp"]);
    expect(shotPaths("../x", "en", "dark")).toEqual([]);
  });

  it("requests the variant matching the mode and renders a blob image", async () => {
    render(<Shot id="anatomy" alt="Anatomy" />);
    expect(h.sent.at(-1)).toMatchObject({ type: "asset", payload: { path: "shots/en/dark/anatomy.webp" } });
    expect(screen.getByRole("img", { name: "Anatomy" }).getAttribute("data-shot-state")).toBe("loading");
    h.answerAsset({ ok: true });
    await waitFor(() => expect(screen.getByRole("img", { name: "Anatomy" }).getAttribute("src")).toBe("blob:mock/0"));
  });

  it("re-requests the light variant after a theme change", async () => {
    render(<Shot id="anatomy" alt="Anatomy" />);
    h.answerAsset({ ok: true });
    await waitFor(() => expect(urls).toHaveLength(1));
    h.emit({ type: "theme", payload: MOCK_THEMES.light });
    await waitFor(() =>
      expect(h.sent.at(-1)).toMatchObject({ type: "asset", payload: { path: "shots/en/light/anatomy.webp" } }),
    );
  });

  it("falls back to the en shot, then to a labelled placeholder", async () => {
    h.emit({ type: "lang", payload: { lang: "hu" } });
    render(
      <SdkLabelsProvider labels={{ shotMissing: (id) => `missing ${id}`, specimenPlaceholder: String, popClose: "x" }}>
        <Shot id="anatomy" alt="Anatomy" />
      </SdkLabelsProvider>,
    );
    expect(h.sent.at(-1)).toMatchObject({ payload: { path: "shots/hu/dark/anatomy.webp" } });
    h.answerAsset({ ok: false, error: "not-found" });
    await waitFor(() => expect(h.sent.at(-1)).toMatchObject({ payload: { path: "shots/en/dark/anatomy.webp" } }));
    h.answerAsset({ ok: false, error: "not-found" });
    await waitFor(() => expect(screen.getByRole("img", { name: "Anatomy" }).textContent).toBe("missing anatomy"));
    expect(screen.getByRole("img", { name: "Anatomy" }).getAttribute("data-shot-state")).toBe("missing");
  });

  it("an invalid id shows the placeholder without any request", async () => {
    render(<Shot id="../secret" alt="Bad" />);
    await waitFor(() => expect(screen.getByRole("img", { name: "Bad" }).getAttribute("data-shot-state")).toBe("missing"));
    expect(h.sent.filter((m) => m.type === "asset")).toHaveLength(0);
  });

  it("useAssetUrl revokes its blob URL on unmount", async () => {
    function P() {
      const a = useAssetUrl(["a.webp"]);
      return <p>{a.status}</p>;
    }
    const { unmount } = render(<P />);
    h.answerAsset({ ok: true });
    await waitFor(() => expect(screen.getByText("ready")).toBeTruthy());
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:mock/0");
  });
});

describe("<Specimen>", () => {
  it("renders a labelled placeholder for an unregistered specimen or fixture", () => {
    render(<Specimen of="session-card" fixture="working" />);
    expect(screen.getByRole("note").textContent).toBe("Live specimen not available yet: session-card (working)");
    registerSpecimens({ "session-card": defineSpecimen({ fixtures: { idle: 1 }, load: async () => ({ default: () => <i /> }) }) });
    render(<Specimen of="session-card" fixture="working" />);
    expect(screen.getAllByRole("note")).toHaveLength(2);
  });

  it("lazy-loads a registered specimen with its typed fixture", async () => {
    registerSpecimens({
      card: defineSpecimen<{ title: string }>({
        fixtures: { a: { title: "Hello" } },
        load: async () => ({ default: ({ fixture }) => <b data-testid="spec">{fixture.title}</b> }),
      }),
    });
    render(
      <Suspense fallback={null}>
        <Specimen of="card" fixture="a" />
      </Suspense>,
    );
    await waitFor(() => expect(screen.getByTestId("spec").textContent).toBe("Hello"));
  });

  it("falls back to the placeholder when the specimen throws", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    registerSpecimens({
      boom: defineSpecimen<number>({
        fixtures: { a: 1 },
        load: async () => ({
          default: () => {
            throw new Error("nope");
          },
        }),
      }),
    });
    render(<Specimen of="boom" fixture="a" />);
    await waitFor(() => expect(screen.getByRole("note")).toBeTruthy());
    warn.mockRestore();
    err.mockRestore();
  });
});

describe("storage shim", () => {
  it("createMemoryStorage implements the Storage contract", () => {
    const s = createMemoryStorage();
    s.setItem("a", "1");
    s.setItem("b", 2 as unknown as string);
    expect(s.getItem("a")).toBe("1");
    expect(s.getItem("b")).toBe("2");
    expect(s.getItem("zz")).toBeNull();
    expect(s.length).toBe(2);
    expect(s.key(0)).toBe("a");
    s.removeItem("a");
    expect(s.length).toBe(1);
    s.clear();
    expect(s.length).toBe(0);
  });

  it("replaces a storage that throws (opaque origin) and leaves a working one alone", () => {
    const working = createMemoryStorage();
    const win = {} as unknown as Window;
    Object.defineProperty(win, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("denied", "SecurityError");
      },
    });
    Object.defineProperty(win, "sessionStorage", { configurable: true, value: working });
    expect(installStorageShim(win)).toEqual(["localStorage"]);
    win.localStorage.setItem("k", "v");
    expect(win.localStorage.getItem("k")).toBe("v");
    expect(win.sessionStorage).toBe(working);
  });
});
