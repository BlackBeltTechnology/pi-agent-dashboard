/**
 * Relative links inside a previewed Markdown file open as files; they never navigate the dashboard (#1246).
 * Uses the real `MarkdownContent` and the real file-link renderer of the app root, through the real hosts.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

vi.mock("../../editor-pane/monaco-setup.js", () => ({}));

const { resolveFileMention } = vi.hoisted(() => ({ resolveFileMention: vi.fn() }));
vi.mock("../../../lib/api/resolve-mention-api.js", () => ({ resolveFileMention }));

const pane = vi.hoisted(() => ({ sessionId: "s1", openInSplit: vi.fn() }));
const split = vi.hoisted(() => ({ value: null as unknown }));
vi.mock("../../split/SplitWorkspaceContext.js", () => ({ useOptionalSplitWorkspace: () => split.value }));

import MarkdownViewer from "../../editor-pane/MarkdownViewer.js";
import { ThemeProvider } from "../../settings/ThemeProvider.js";
import { defaultFileLink } from "../../tool-renderers/make-tool-context.js";
import { DocumentFileLinkContext } from "../document-file-link.js";
import { FilePreviewOverlay } from "../FilePreviewOverlay.js";
import { MarkdownPreview } from "../MarkdownPreview.js";

const FILES: Record<string, string> = {
  "docs/a/readme.md": "[next](../b/next.md)\n\nsee src/plain.ts\n\n[web](https://example.com/) [here](#part)",
  "/w/r/docs/b/next.md": "# Next file\n\n[third](sub/third.md)",
  "/w/r/docs/b/sub/third.md": "# Third file",
};

let location: ReturnType<typeof memoryLocation>;

beforeEach(() => {
  location = memoryLocation({ path: "/", record: true });
  split.value = null;
  resolveFileMention.mockImplementation(async (cwd: string, path: string) => ({ resolved: `${cwd}/${path}` }));
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const path = new URL(String(input), "http://x").searchParams.get("path") ?? "";
    return new Response(JSON.stringify({ success: true, data: { type: "file", content: FILES[path] ?? "", mtime: 1 } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resolveFileMention.mockReset();
  pane.openInSplit.mockReset();
});

function show(ui: React.ReactElement) {
  return render(
    <Router hook={location.hook}>
      <ThemeProvider>
        <DocumentFileLinkContext.Provider value={defaultFileLink}>{ui}</DocumentFileLinkContext.Provider>
      </ThemeProvider>
    </Router>,
  );
}

const viewer = <MarkdownViewer cwd="/w/r" path="docs/a/readme.md" kind="markdown" mimeType="text/markdown" size={0} />;

describe("relative links in a Markdown preview (#1246)", () => {
  it("editor pane: opens the linked file in the pane of the same session", async () => {
    split.value = pane;
    show(viewer);
    fireEvent.click(await screen.findByRole("button", { name: "next" }));
    await waitFor(() => expect(pane.openInSplit).toHaveBeenCalledWith("docs/b/next.md", undefined));
    expect(location.history).toEqual(["/"]);
  });

  it.each([
    ["preview overlay", <FilePreviewOverlay key="o" cwd="/w/r" path="docs/a/readme.md" onClose={() => {}} />],
    ["preview card", <MarkdownPreview key="c" target={{ kind: "file", cwd: "/w/r", path: "docs/a/readme.md" }} />],
  ])("%s: shows the linked file in the overlay", async (_name, ui) => {
    // The session's pane exists, but these hosts are not part of it.
    split.value = pane;
    show(ui);
    fireEvent.click(await screen.findByRole("button", { name: "next" }));
    expect(await screen.findByRole("heading", { name: "Next file" })).toBeTruthy();
    expect(pane.openInSplit).not.toHaveBeenCalled();
    expect(location.history).toEqual(["/"]);
  });

  it("overlay: a link in the linked file resolves from that file's folder", async () => {
    show(<FilePreviewOverlay cwd="/w/r" path="docs/a/readme.md" onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "next" }));
    fireEvent.click(await screen.findByRole("button", { name: "third" }));
    expect(await screen.findByRole("heading", { name: "Third file" })).toBeTruthy();
    expect(resolveFileMention).toHaveBeenLastCalledWith("/w/r", "docs/b/sub/third.md", undefined);
  });

  it("editor pane: a document opened by absolute path keeps its own folder", async () => {
    split.value = pane;
    show(<MarkdownViewer cwd="/w/r" path="/w/r/docs/b/next.md" kind="markdown" mimeType="text/markdown" size={0} />);
    fireEvent.click(await screen.findByRole("button", { name: "third" }));
    await waitFor(() => expect(pane.openInSplit).toHaveBeenCalledWith("docs/b/sub/third.md", undefined));
  });

  it("a missing target is marked on the link and opens nothing", async () => {
    split.value = pane;
    resolveFileMention.mockResolvedValue({ resolved: null });
    show(viewer);
    const link = await screen.findByRole("button", { name: "next" });
    fireEvent.click(link);
    await waitFor(() => expect(link.getAttribute("data-not-found")).toBe("true"));
    expect(pane.openInSplit).not.toHaveBeenCalled();
  });

  it("other links and plain text stay as they were", async () => {
    show(viewer);
    expect((await screen.findByRole("link", { name: "web" })).getAttribute("target")).toBe("_blank");
    expect(screen.getByRole("link", { name: "here" }).getAttribute("href")).toBe("#part");
    expect(screen.queryByRole("button", { name: /plain\.ts/ })).toBeNull();
  });
});
