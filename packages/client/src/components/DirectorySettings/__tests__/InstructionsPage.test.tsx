/**
 * Agent instructions (Settings + Folder settings): instruction files only, drafts per file, Save bar,
 * Create AGENTS.md, read-only Global files, `?file=` URL, changed-on-disk warning, failed save.
 * See change: redesign-settings-ux-and-onboarding (tasks 12.4, 16.4, 16.5; scenarios 19.57-19.62, 19.164, 19.198).
 */
import { type RegisteredSource, SettingsDraftProvider, type SettingsDraftRegistry } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// Heavy parts → plain stand-ins: Monaco is a textarea, the markdown renderer prints the text.
vi.mock("../../editor-pane/MarkdownEditor.js", () => ({
  MarkdownEditor: ({ value, onChange, readOnly }: { value: string; onChange: (v: string) => void; readOnly?: boolean }) => (
    <textarea data-testid="monaco" value={value} readOnly={readOnly} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock("../../preview/MarkdownContent.js", () => ({
  MarkdownContent: ({ content }: { content: string }) => <div data-testid="rendered-md">{content}</div>,
}));

import { RouteBackedOverlay } from "../../overlay/RouteBackedOverlay.js";
import { InstructionsPage } from "../InstructionsPage.js";

const FOLDER_FILES = ["AGENTS.md", "CLAUDE.md", "packages/server/AGENTS.md", "README.md", "docs/architecture.md", ".pi/skills/review/SKILL.md"];
const GLOBAL_FILES = ["AGENTS.md", "SYSTEM.md", "skills/review/SKILL.md"];

interface Disk { [absPath: string]: { content: string; mtime: number } }

/** A fake server: candidates per scope, md-read from `disk`, write/delete recorded. */
function mockServer(opts: { folder?: string[]; global?: string[]; writeStatus?: number; disk?: Disk } = {}) {
  const disk: Disk = opts.disk ?? {};
  for (const r of opts.folder ?? FOLDER_FILES) disk[`/repo/${r}`] ??= { content: `# folder ${r}`, mtime: 111 };
  for (const r of opts.global ?? GLOBAL_FILES) disk[`/home/.pi/agent/${r}`] ??= { content: `# global ${r}`, mtime: 111 };
  const reads: string[] = [];
  const writes: Array<Record<string, unknown>> = [];
  const deletes: Array<Record<string, unknown>> = [];
  const fetchMock = vi.fn((url: unknown, init?: { method?: string; body?: string }) => {
    const u = String(url);
    const ok = (data: unknown) => Promise.resolve({ status: 200, ok: true, json: () => Promise.resolve({ success: true, data }) });
    if (u.includes("/api/file/md-candidates")) {
      const folder = u.includes("cwd=");
      const files = folder ? opts.folder ?? FOLDER_FILES : opts.global ?? GLOBAL_FILES;
      const root = folder ? "/repo" : "/home/.pi/agent";
      return ok({ candidates: files.filter((r) => disk[`${root}/${r}`]).map((relPath) => ({ relPath, path: `${root}/${relPath}` })) });
    }
    if (u.includes("/api/file/md-read")) {
      const path = decodeURIComponent(/path=([^&]+)/.exec(u)![1]);
      reads.push(path);
      const f = disk[path];
      return f ? ok({ content: f.content, mtime: f.mtime }) : Promise.resolve({ status: 404, json: () => Promise.resolve({ success: false, error: "gone" }) });
    }
    if (u.includes("/api/file/write")) {
      const body = JSON.parse(init!.body!);
      writes.push(body);
      if (opts.writeStatus && opts.writeStatus !== 200) return Promise.resolve({ status: opts.writeStatus, json: () => Promise.resolve({ success: false, error: opts.writeStatus === 409 ? "changed" : "boom" }) });
      disk[body.path] = { content: body.content, mtime: 222 };
      return ok({ mtime: 222 });
    }
    if (u.includes("/api/file/delete")) {
      const body = JSON.parse(init!.body!);
      deletes.push(body);
      delete disk[body.path];
      return ok({});
    }
    return Promise.resolve({ status: 404, json: () => Promise.resolve({ success: false }) });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { disk, reads, writes, deletes, fetchMock };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const FOLDER_URL = "/folder/Zm9v/settings/agent-instructions";
const row = (scope: string, slug: string) => screen.getByTestId(`ai-file-${scope}-${slug}`);
const listNames = () => within(screen.getByTestId("ai-list")).queryAllByRole("button").map((b) => b.getAttribute("data-testid")).filter((x) => x?.startsWith("ai-file-"));

describe("Agent instructions — file list", () => {
  it("AE56: lists only instruction files — folder files under In this folder, Global files under Also applies", async () => {
    window.history.replaceState(null, "", FOLDER_URL);
    mockServer();
    render(<InstructionsPage cwd="/repo" />);
    await screen.findByTestId("monaco");
    expect(listNames()).toEqual([
      "ai-file-folder-agents-md", "ai-file-folder-claude-md", "ai-file-folder-packages-server-agents-md",
      "ai-file-global-agents-md", "ai-file-global-system-md",
    ]);
    expect(within(screen.getByTestId("ai-list")).getByText("In this folder")).toBeTruthy();
    expect(within(screen.getByTestId("ai-list")).getByText("Also applies")).toBeTruthy();
    expect(within(row("folder", "agents-md")).getByText("This folder")).toBeTruthy();
    expect(within(row("global", "system-md")).getByText("Global")).toBeTruthy();
    expect(within(row("folder", "packages-server-agents-md")).getByText("packages/server")).toBeTruthy();
    expect(within(row("folder", "agents-md")).getByText("folder root")).toBeTruthy();
  });

  it("lists the top-level files of ~/.pi/agent in Settings, not skill markdown", async () => {
    window.history.replaceState(null, "", "/settings/agent-instructions");
    mockServer();
    render(<InstructionsPage />);
    await screen.findByTestId("monaco");
    expect(listNames()).toEqual(["ai-file-global-agents-md", "ai-file-global-system-md"]);
    expect(screen.queryByText("Also applies")).toBeNull();
  });
});

describe("Agent instructions — ?file= selection (19.59 AE59)", () => {
  it("AE59: ?file=AGENTS.md selects it; no ?file= selects AGENTS.md", async () => {
    window.history.replaceState(null, "", `${FOLDER_URL}?file=CLAUDE.md`);
    mockServer();
    render(<InstructionsPage cwd="/repo" />);
    await waitFor(() => expect(row("folder", "claude-md").getAttribute("aria-current")).toBe("true"));
    cleanup();
    window.history.replaceState(null, "", FOLDER_URL);
    render(<InstructionsPage cwd="/repo" />);
    await waitFor(() => expect(row("folder", "agents-md").getAttribute("aria-current")).toBe("true"));
  });

  it("AE59: an unknown or traversing ?file= falls back to the default and never reads it", async () => {
    window.history.replaceState(null, "", `${FOLDER_URL}?file=${encodeURIComponent("../../etc/passwd")}`);
    const server = mockServer();
    render(<InstructionsPage cwd="/repo" />);
    await waitFor(() => expect(row("folder", "agents-md").getAttribute("aria-current")).toBe("true"));
    await screen.findByTestId("monaco");
    expect(server.reads.some((p) => p.includes("etc/passwd"))).toBe(false);
    cleanup();
    window.history.replaceState(null, "", `${FOLDER_URL}?file=does/not/exist.md`);
    render(<InstructionsPage cwd="/repo" />);
    await waitFor(() => expect(row("folder", "agents-md").getAttribute("aria-current")).toBe("true"));
  });

  it("AE59: ?file=global:AGENTS.md selects the Global file, read-only", async () => {
    window.history.replaceState(null, "", `${FOLDER_URL}?file=global:AGENTS.md`);
    mockServer();
    render(<InstructionsPage cwd="/repo" />);
    await waitFor(() => expect(row("global", "agents-md").getAttribute("aria-current")).toBe("true"));
    expect((await screen.findByTestId("monaco") as HTMLTextAreaElement).readOnly).toBe(true);
  });

  it("picking a file pushes ?file= (a Global file in Folder settings gets the global: prefix)", async () => {
    window.history.replaceState(null, "", FOLDER_URL);
    mockServer();
    render(<InstructionsPage cwd="/repo" />);
    await screen.findByTestId("monaco");
    fireEvent.click(row("folder", "packages-server-agents-md"));
    await waitFor(() => expect(window.location.search).toBe("?file=packages/server/AGENTS.md"));
    fireEvent.click(row("global", "agents-md"));
    await waitFor(() => expect(window.location.search).toBe("?file=global:AGENTS.md"));
  });
});

describe("Agent instructions — read-only Global file (19.60 AE60)", () => {
  it("AE60: shows the line, no ⋮ menu, a read-only editor, and Edit in Global opens Settings on that file", async () => {
    window.history.replaceState(null, "", `${FOLDER_URL}?file=global:AGENTS.md`);
    mockServer();
    render(<InstructionsPage cwd="/repo" />);
    await screen.findByTestId("monaco");
    expect(screen.getByTestId("ai-readonly").textContent).toContain("Comes from Global, so it is read-only here.");
    expect(screen.queryByTestId("settings-overflow-menu")).toBeNull();
    fireEvent.click(screen.getByTestId("ai-edit-global"));
    await waitFor(() => expect(window.location.pathname + window.location.search).toBe("/settings/agent-instructions?file=AGENTS.md"));
    cleanup();
    mockServer();
    render(<InstructionsPage />);
    expect(((await screen.findByTestId("monaco")) as HTMLTextAreaElement).readOnly).toBe(false);
    expect(screen.queryByTestId("ai-readonly")).toBeNull();
  });
});

describe("Agent instructions — Create AGENTS.md (19.61 AE61)", () => {
  it("AE61: an empty folder offers the line and the primary action; Create opens a starter, unsaved, with no write; Discard returns the empty state", async () => {
    window.history.replaceState(null, "", FOLDER_URL);
    const server = mockServer({ folder: [], global: [] });
    render(<InstructionsPage cwd="/repo" />);
    expect((await screen.findByTestId("ai-empty")).textContent).toContain("No AGENTS.md in repo yet");
    fireEvent.click(screen.getByTestId("ai-create"));
    const ta = (await screen.findByTestId("monaco")) as HTMLTextAreaElement;
    expect(ta.value).toMatch(/^# repo/);
    expect(screen.getByTestId("settings-save-bar").textContent).toContain("1 unsaved change");
    expect(server.writes).toHaveLength(0);
    fireEvent.click(screen.getByTestId("discard-btn"));
    await screen.findByTestId("ai-empty");
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
  });

  it("AE61: Settings with no Global file says 'No global instructions yet'", async () => {
    window.history.replaceState(null, "", "/settings/agent-instructions");
    mockServer({ folder: [], global: [] });
    render(<InstructionsPage />);
    expect((await screen.findByTestId("ai-empty")).textContent).toContain("No global instructions yet");
  });

  it("saving a created file writes it with create:true", async () => {
    window.history.replaceState(null, "", FOLDER_URL);
    const server = mockServer({ folder: [], global: [] });
    render(<InstructionsPage cwd="/repo" />);
    fireEvent.click(await screen.findByTestId("ai-create"));
    await screen.findByTestId("monaco");
    fireEvent.click(screen.getByTestId("save-btn"));
    await waitFor(() => expect(server.writes).toHaveLength(1));
    expect(server.writes[0]).toMatchObject({ cwd: "/repo", path: "/repo/AGENTS.md", create: true });
  });

  it("Add a file validates the name for the scope", async () => {
    window.history.replaceState(null, "", FOLDER_URL);
    mockServer();
    render(<InstructionsPage cwd="/repo" />);
    await screen.findByTestId("monaco");
    fireEvent.click(screen.getByTestId("ai-add"));
    fireEvent.change(screen.getByTestId("ai-add-input"), { target: { value: "README.md" } });
    fireEvent.click(screen.getByTestId("ai-add-confirm"));
    expect(screen.getByTestId("ai-add-error").textContent).toMatch(/AGENTS\.md/);
    fireEvent.change(screen.getByTestId("ai-add-input"), { target: { value: "packages/client/AGENTS.md" } });
    fireEvent.click(screen.getByTestId("ai-add-confirm"));
    await waitFor(() => expect(row("folder", "packages-client-agents-md")).toBeTruthy());
    expect(screen.getByTestId("settings-save-bar").textContent).toContain("1 unsaved change");
  });
});

describe("Agent instructions — edit, Preview, Delete (19.62 AE62)", () => {
  it("AE62: typing joins the Save bar with the row dot and '· changed, not saved'; Preview shows the draft; Delete asks first", async () => {
    window.history.replaceState(null, "", "/settings/agent-instructions?file=SYSTEM.md");
    const server = mockServer();
    const sources = new Map<string, RegisteredSource>();
    const registry: SettingsDraftRegistry = { upsert: (id, s) => { sources.set(id, s); }, remove: (id) => { sources.delete(id); } };
    render(<SettingsDraftProvider registry={registry}><InstructionsPage /></SettingsDraftProvider>);
    const ta = (await screen.findByTestId("monaco")) as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: `${ta.value}x` } });
    expect(sources.get("agent-instructions")?.isDirty).toBe(true);
    expect(within(row("global", "system-md")).getByTestId("ai-file-dirty")).toBeTruthy();
    expect(screen.getByTestId("ai-changed").textContent).toContain("changed, not saved");
    expect(screen.queryByTestId("save-btn")).toBeNull(); // the shell owns Save; the page has no button
    fireEvent.click(within(screen.getByTestId("ai-toolbar")).getByRole("radio", { name: "Preview" }));
    expect((await screen.findByTestId("rendered-md")).textContent).toBe("# global SYSTEM.mdx");
    fireEvent.click(within(screen.getByTestId("ai-toolbar")).getByRole("radio", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "More actions for SYSTEM.md" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete file…" }));
    expect(screen.getByTestId("ai-confirm").textContent).toContain("Delete SYSTEM.md? pi stops reading it.");
    fireEvent.click(within(screen.getByTestId("ai-confirm")).getByRole("button", { name: "Cancel" }));
    expect(server.deletes).toHaveLength(0);
    // the shell's Save commits the draft
    await act(async () => { await sources.get("agent-instructions")!.commit(); });
    expect(server.writes[0]).toMatchObject({ path: "/home/.pi/agent/SYSTEM.md", mtime: 111 });
  });

  it("Delete file… → Delete removes it from disk and the list", async () => {
    window.history.replaceState(null, "", `${FOLDER_URL}?file=packages/server/AGENTS.md`);
    const server = mockServer();
    render(<InstructionsPage cwd="/repo" />);
    await screen.findByTestId("monaco");
    fireEvent.click(screen.getByRole("button", { name: "More actions for packages/server/AGENTS.md" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete file…" }));
    fireEvent.click(screen.getByTestId("ai-confirm-delete"));
    await waitFor(() => expect(server.deletes).toEqual([{ cwd: "/repo", path: "/repo/packages/server/AGENTS.md" }]));
    await waitFor(() => expect(screen.queryByTestId("ai-file-folder-packages-server-agents-md")).toBeNull());
  });

  it("an edit in one file survives switching to another (drafts per file)", async () => {
    window.history.replaceState(null, "", FOLDER_URL);
    mockServer();
    render(<InstructionsPage cwd="/repo" />);
    const ta = (await screen.findByTestId("monaco")) as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "# changed" } });
    fireEvent.click(row("folder", "claude-md"));
    await waitFor(() => expect(row("folder", "claude-md").getAttribute("aria-current")).toBe("true"));
    expect(within(row("folder", "agents-md")).getByTestId("ai-file-dirty")).toBeTruthy();
    fireEvent.click(row("folder", "agents-md"));
    await waitFor(() => expect((screen.getByTestId("monaco") as HTMLTextAreaElement).value).toBe("# changed"));
  });
});

describe("Agent instructions — changed on disk (19.164 AF31)", () => {
  it("AF31: warns, blocks Save with 'Reload or discard to save', and Reload from disk replaces the draft", async () => {
    window.history.replaceState(null, "", FOLDER_URL);
    const server = mockServer();
    render(<InstructionsPage cwd="/repo" />);
    const ta = (await screen.findByTestId("monaco")) as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "# my edit" } });
    server.disk["/repo/AGENTS.md"] = { content: "# from disk", mtime: 999 };
    act(() => { window.dispatchEvent(new Event("focus")); });
    expect((await screen.findByTestId("ai-stale")).textContent).toContain("This file changed on disk after you opened it. Saving would overwrite it.");
    expect(screen.getByTestId("settings-save-invalid").textContent).toContain("Reload or discard to save");
    expect((screen.getByTestId("save-btn") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId("ai-reload"));
    await waitFor(() => expect((screen.getByTestId("monaco") as HTMLTextAreaElement).value).toBe("# from disk"));
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
    expect(screen.queryByTestId("ai-stale")).toBeNull();
  });
});

describe("Agent instructions — failed save (19.198 AX24)", () => {
  it("AX24: a 500 keeps the draft and the row dot and the Save bar offers Retry", async () => {
    window.history.replaceState(null, "", FOLDER_URL);
    mockServer({ writeStatus: 500 });
    render(<InstructionsPage cwd="/repo" />);
    const ta = (await screen.findByTestId("monaco")) as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "# my edit" } });
    fireEvent.click(screen.getByTestId("save-btn"));
    expect((await screen.findByTestId("settings-save-error")).textContent).toContain("boom");
    expect(screen.getByTestId("save-retry-btn")).toBeTruthy();
    expect(within(row("folder", "agents-md")).getByTestId("ai-file-dirty")).toBeTruthy();
    expect((screen.getByTestId("monaco") as HTMLTextAreaElement).value).toBe("# my edit");
  });
});

describe("Agent instructions — retired layout (16.5)", () => {
  it("renders no instructions tree, resize gutter or phone back control", async () => {
    window.history.replaceState(null, "", FOLDER_URL);
    mockServer();
    render(<InstructionsPage cwd="/repo" />);
    await screen.findByTestId("monaco");
    for (const id of ["tree-gutter", "instructions-mobile-back", "instructions-back-confirm", "file-picker", "instructions-save-btn"]) expect(screen.queryByTestId(id)).toBeNull();
  });

  it("reads none of the retired tree prefs", async () => {
    window.history.replaceState(null, "", FOLDER_URL);
    mockServer();
    const get = vi.spyOn(Storage.prototype, "getItem");
    render(<InstructionsPage cwd="/repo" />);
    await screen.findByTestId("monaco");
    expect(get.mock.calls.map((c) => c[0]).filter((k) => /dirset-(width|collapsed)/.test(String(k)))).toEqual([]);
  });
});

// Task 6.4 / risk R1: Folder settings owns its dirty state, so a dismissal gesture of the overlay must ask first.
describe("overlay dismissal guard", () => {
  const inOverlay = (onDismiss: () => void) =>
    render(
      <RouteBackedOverlay background={{ path: "/", search: "" }} backgroundContent={<div />} onDismiss={onDismiss} testId="fs">
        <InstructionsPage cwd="/repo" />
      </RouteBackedOverlay>,
    );

  it("prompts instead of discarding when there are unsaved edits", async () => {
    mockServer();
    const onDismiss = vi.fn();
    inOverlay(onDismiss);
    fireEvent.change((await screen.findByTestId("monaco")) as HTMLTextAreaElement, { target: { value: "# changed" } });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onDismiss).not.toHaveBeenCalled();
    expect(screen.getByTestId("instructions-overlay-leave-confirm")).toBeDefined();
    expect((screen.getByTestId("monaco") as HTMLTextAreaElement).value).toBe("# changed");
  });

  it("leaves once the discard is confirmed", async () => {
    mockServer();
    const onDismiss = vi.fn();
    inOverlay(onDismiss);
    fireEvent.change((await screen.findByTestId("monaco")) as HTMLTextAreaElement, { target: { value: "# changed" } });
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByTestId("instructions-overlay-leave-confirm-action"));
    await waitFor(() => expect(onDismiss).toHaveBeenCalledTimes(1));
  });

  it("dismisses immediately while clean", async () => {
    mockServer();
    const onDismiss = vi.fn();
    inOverlay(onDismiss);
    await screen.findByTestId("monaco");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("instructions-overlay-leave-confirm")).toBeNull();
  });
});
