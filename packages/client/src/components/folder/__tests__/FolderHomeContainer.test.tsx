/**
 * `/folder/:cwd` marker gate: marker present → HomeFrame replaces the centered prompt;
 * absent / invalid / failed read / unloadable entry → DirectoryHomeView unchanged.
 * Deeper routes never reach this container (branch selection lives in ShellContent, see
 * the deeper-route test there).
 * See change: add-welcome-tutorial (directory-home-page spec).
 */
import type { FolderHomeData } from "@blackbelt-technology/pi-dashboard-shared/home-marker.js";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetFolderHomeCache } from "../../../hooks/useFolderHome.js";
import { FolderHomeContainer } from "../FolderHomeContainer.js";

vi.mock("../DirectoryHomeView.js", () => ({
  DirectoryHomeView: ({ cwd }: { cwd: string }) => <div data-testid="directory-home">dir:{cwd}</div>,
}));
vi.mock("../HomeFrame.js", () => ({
  HomeFrame: (p: { cwd: string; dirId: string; firstParty: boolean; statusInputs: unknown; onLoadFailed: () => void }) => (
    <div data-testid="home-frame" data-dir-id={p.dirId} data-first-party={String(p.firstParty)} data-inputs={JSON.stringify(p.statusInputs)}>
      <button type="button" data-testid="fail-load" onClick={p.onLoadFailed} />
    </div>
  ),
}));
vi.mock("../../../hooks/useFolderCommands.js", () => ({ useFolderCommands: () => ({ commands: [], origin: "none" }) }));
vi.mock("../../../hooks/useModelCatalogue.js", () => ({ useModelCatalogue: () => ({ models: [] }) }));

const fetchFolderHome = vi.fn<(cwd: string) => Promise<FolderHomeData>>();
vi.mock("../../../lib/api/folder-home-api.js", () => ({ fetchFolderHome: (cwd: string) => fetchFolderHome(cwd) }));

const MARKER = { v: 1 as const, entry: "{lang}/index.html", fallback: "en", showPrompt: false };
const base = { cwd: "/p/a", onSpawnSession: vi.fn() };

beforeEach(() => {
  resetFolderHomeCache();
  fetchFolderHome.mockReset();
});
afterEach(cleanup);

describe("FolderHomeContainer marker gate", () => {
  it("renders the marker page instead of the directory home when the marker is valid", async () => {
    fetchFolderHome.mockResolvedValue({ state: "ok", dirId: "d9", marker: MARKER, firstParty: true });
    render(<FolderHomeContainer {...base} pinnedCount={4} totalSessionCount={9} />);
    const frame = await screen.findByTestId("home-frame");
    expect(frame.getAttribute("data-dir-id")).toBe("d9");
    expect(frame.getAttribute("data-first-party")).toBe("true");
    expect(JSON.parse(frame.getAttribute("data-inputs") ?? "{}")).toEqual({ pinnedCount: 4, sessionCount: 9 });
    expect(screen.queryByTestId("directory-home")).toBeNull();
  });

  it("passes the server's other-tier verdict through", async () => {
    fetchFolderHome.mockResolvedValue({ state: "ok", dirId: "d1", marker: MARKER, firstParty: false });
    render(<FolderHomeContainer {...base} />);
    expect((await screen.findByTestId("home-frame")).getAttribute("data-first-party")).toBe("false");
  });

  it("renders today's directory home when there is no marker", async () => {
    fetchFolderHome.mockResolvedValue({ state: "none" });
    render(<FolderHomeContainer {...base} />);
    expect((await screen.findByTestId("directory-home")).textContent).toBe("dir:/p/a");
    expect(screen.queryByTestId("home-frame")).toBeNull();
  });

  it("fails open on an invalid marker and logs it once", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchFolderHome.mockResolvedValue({ state: "invalid", reason: "malformed-json" });
    const a = render(<FolderHomeContainer {...base} />);
    await screen.findByTestId("directory-home");
    a.unmount();
    render(<FolderHomeContainer {...base} />);
    await screen.findByTestId("directory-home");
    expect(screen.queryByTestId("home-frame")).toBeNull();
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("malformed-json"))).toHaveLength(1);
    warn.mockRestore();
  });

  it("fails open when the marker read fails (resolves as none)", async () => {
    fetchFolderHome.mockResolvedValue({ state: "none" });
    render(<FolderHomeContainer {...base} />);
    await screen.findByTestId("directory-home");
  });

  it("holds the pane blank, not the prompt, while the first read is in flight", async () => {
    let release: (v: FolderHomeData) => void = () => {};
    fetchFolderHome.mockReturnValue(new Promise((r) => (release = r)));
    render(<FolderHomeContainer {...base} />);
    expect(screen.getByTestId("folder-home-loading")).toBeTruthy();
    expect(screen.queryByTestId("directory-home")).toBeNull();
    release({ state: "none" });
    await screen.findByTestId("directory-home");
  });

  it("falls back to the directory home when the marker entry cannot be loaded", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchFolderHome.mockResolvedValue({ state: "ok", dirId: "d1", marker: MARKER, firstParty: false });
    render(<FolderHomeContainer {...base} />);
    (await screen.findByTestId("fail-load")).click();
    await waitFor(() => expect(screen.getByTestId("directory-home")).toBeTruthy());
    expect(screen.queryByTestId("home-frame")).toBeNull();
  });
});
