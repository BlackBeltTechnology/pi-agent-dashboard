import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../App";
import { CHAPTER_IDS, CHAPTERS, visibleChapters } from "../chapters/registry";
import { registerCatalog, resetCatalogs } from "../i18n";
import { en } from "../i18n/en";
import { hu } from "../i18n/hu";
import { chapterFromHash } from "../route";
import { setHomeClient } from "../sdk";
import { type Harness, installHarness } from "../sdk/__tests__/test-harness";
import { mockStatus } from "../sdk/mock-bridge";

let h: Harness;

beforeEach(() => {
  window.location.hash = "";
  h = installHarness();
});

afterEach(() => {
  setHomeClient(null);
  resetCatalogs();
  window.location.hash = "";
});

const navLinks = () => within(screen.getByRole("navigation")).getAllByRole("link");

describe("chapter registry", () => {
  it("keeps the spec order and one lazy component per chapter", () => {
    expect(CHAPTERS.map((c) => c.id)).toEqual([...CHAPTER_IDS]);
    expect(CHAPTER_IDS).toEqual([
      "welcome",
      "connect-provider",
      "model-roles",
      "first-project",
      "kb-dox",
      "chat",
      "extensions",
      "everyday",
      "remote",
      "troubleshooting",
    ]);
  });

  it("hides remote unless features.remoteAccessSafe === true", () => {
    const ids = (s: Parameters<typeof visibleChapters>[0]) => visibleChapters(s).map((c) => c.id);
    expect(ids(null)).not.toContain("remote");
    expect(ids(mockStatus(false))).not.toContain("remote");
    expect(ids(mockStatus(true))).toContain("remote");
    expect(ids(mockStatus(true))).toHaveLength(CHAPTER_IDS.length);
  });
});

describe("hash routing", () => {
  it("parses #/id and ignores anything else", () => {
    expect(chapterFromHash("#/kb-dox")).toBe("kb-dox");
    expect(chapterFromHash("#/kb-dox/section")).toBe("kb-dox");
    expect(chapterFromHash("#main")).toBeNull();
    expect(chapterFromHash("")).toBeNull();
    expect(chapterFromHash("#/%E0%A4%A")).toBeNull();
  });
});

describe("<App>", () => {
  it("renders the first chapter's placeholder h1 and the nav with 9 chapters (remote hidden)", async () => {
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: en["chapter.welcome.title"] })).toBeTruthy();
    const links = navLinks();
    expect(links).toHaveLength(CHAPTER_IDS.length - 1);
    expect(links[0]?.getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("navigation").getAttribute("aria-label")).toBe(en["nav.label"]);
  });

  it("navigates by clicking a nav link, mirroring the hash", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("link", { name: en["chapter.model-roles.title"] }));
    expect(await screen.findByRole("heading", { level: 1, name: en["chapter.model-roles.title"] })).toBeTruthy();
    expect(window.location.hash).toBe("#/model-roles");
    expect(screen.getByRole("link", { name: en["chapter.model-roles.title"] }).getAttribute("aria-current")).toBe("page");
  });

  it("follows a hashchange", async () => {
    render(<App />);
    await screen.findByRole("heading", { level: 1 });
    act(() => {
      window.location.hash = "#/troubleshooting";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(await screen.findByRole("heading", { level: 1, name: en["chapter.troubleshooting.title"] })).toBeTruthy();
  });

  it("shows the remote chapter only when the status says it is safe", async () => {
    render(<App />);
    await screen.findByRole("heading", { level: 1 });
    h.emit({ type: "status", payload: mockStatus(true) });
    const link = screen.getByRole("link", { name: en["chapter.remote.title"] });
    fireEvent.click(link);
    expect(await screen.findByRole("heading", { level: 1, name: en["chapter.remote.title"] })).toBeTruthy();
    // Safety flips off → the chapter vanishes and the selection falls back to the first chapter.
    h.emit({ type: "status", payload: mockStatus(false) });
    await waitFor(() => expect(screen.queryByRole("link", { name: en["chapter.remote.title"] })).toBeNull());
    expect(await screen.findByRole("heading", { level: 1, name: en["chapter.welcome.title"] })).toBeTruthy();
  });

  it("an unknown or hidden hash falls back to the first chapter", async () => {
    window.location.hash = "#/remote";
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: en["chapter.welcome.title"] })).toBeTruthy();
  });

  it("switches language live (catalog bundled) and sets <html lang>", async () => {
    registerCatalog("hu", hu);
    render(<App />);
    await screen.findByRole("heading", { level: 1 });
    h.emit({ type: "lang", payload: { lang: "hu" } });
    expect(await screen.findByRole("heading", { level: 1, name: hu["chapter.welcome.title"] })).toBeTruthy();
    expect(document.documentElement.lang).toBe("hu");
    expect(screen.getByRole("navigation").getAttribute("aria-label")).toBe(hu["nav.label"]);
  });

  it("applies pushed theme tokens to :root", async () => {
    render(<App />);
    await screen.findByRole("heading", { level: 1 });
    h.emit({ type: "theme", payload: { mode: "light", name: "base", vars: { "--bg-primary": "#fff" } } });
    expect(document.documentElement.style.getPropertyValue("--bg-primary")).toBe("#fff");
  });
});
