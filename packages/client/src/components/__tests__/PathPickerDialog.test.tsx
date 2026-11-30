import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PathPickerDialog } from "../primitives/PathPickerDialog.js";

const mockBrowse = vi.fn();
const mockClassify = vi.fn();
vi.mock("../../lib/api/browse-api.js", () => ({
  browseDirectory: (...args: unknown[]) => mockBrowse(...args),
  classifyPaths: (...args: unknown[]) => mockClassify(...args),
}));

afterEach(() => cleanup());

describe("PathPickerDialog (ui:path-picker host wrapper)", () => {
  const onSelect = vi.fn();
  const onCancel = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockBrowse.mockResolvedValue({
      current: "/r",
      parent: "/",
      entries: [
        { name: "docs", path: "/r/docs" },
        { name: "README.md", path: "/r/README.md" },
      ],
    });
    mockClassify.mockResolvedValue({});
  });

  const renderDialog = () => render(<PathPickerDialog open onSelect={onSelect} onCancel={onCancel} />);
  const typePath = async (value: string) => {
    await waitFor(() => expect(screen.getByRole("textbox")).toBeTruthy());
    fireEvent.change(screen.getByRole("textbox"), { target: { value } });
  };

  it("selection: confirm /r/docs calls onSelect once with the path", async () => {
    renderDialog();
    await typePath("/r/docs");
    fireEvent.click(screen.getByText("Select"));
    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1));
    expect(onSelect).toHaveBeenCalledWith("/r/docs");
  });

  it("cancel button and Escape call onCancel, never onSelect", async () => {
    renderDialog();
    await waitFor(() => expect(screen.getByRole("textbox")).toBeTruthy());
    fireEvent.click(screen.getByText("Cancel"));
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("non-directory: browse rejects → inline error, no onSelect", async () => {
    renderDialog();
    await typePath("/r/README.md");
    // the picker lists /r (resolves); verifying the confirmed FILE path rejects
    mockBrowse.mockImplementation(async (p?: string) => {
      if (p === "/r/README.md") throw new Error("not a directory");
      return { current: "/r", parent: "/", entries: [{ name: "README.md", path: "/r/README.md" }] };
    });
    fireEvent.click(screen.getByText("Select"));
    await waitFor(() => expect(screen.getByTestId("path-picker-error")).toBeTruthy());
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("renders nothing when closed", () => {
    const { container } = render(<PathPickerDialog open={false} onSelect={onSelect} onCancel={onCancel} />);
    expect(container.innerHTML).toBe("");
  });

  // See change: add-provider-env-config (E38)
  describe("file mode", () => {
    const fileListing = {
      current: "/r",
      parent: "/",
      entries: [
        { name: "secrets", path: "/r/secrets" },
        { name: "vertex-sa.json", path: "/r/vertex-sa.json", isFile: true },
      ],
    };
    const renderFile = () =>
      render(<PathPickerDialog open mode="file" accept={[".json"]} onSelect={onSelect} onCancel={onCancel} />);

    it("commits a verified file via the parent listing with files=1 and ext", async () => {
      mockBrowse.mockResolvedValue(fileListing);
      renderFile();
      await typePath("/r/vertex-sa.json");
      fireEvent.click(screen.getByText("Select"));
      await waitFor(() => expect(onSelect).toHaveBeenCalledWith("/r/vertex-sa.json"));
      expect(mockBrowse).toHaveBeenCalledWith("/r", expect.objectContaining({ files: true }));
      expect(mockBrowse.mock.calls.some((c) => (c[1] as { ext?: string[] })?.ext?.[0] === ".json")).toBe(true);
    });

    it("refuses a typed directory", async () => {
      mockBrowse.mockResolvedValue(fileListing);
      renderFile();
      await typePath("/r/secrets");
      fireEvent.click(screen.getByText("Select"));
      await waitFor(() => expect(screen.getByTestId("path-picker-error")).toBeTruthy());
      expect(screen.getByTestId("path-picker-error").textContent).toMatch(/file/i);
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("clicking a file cancels a pending typeahead fetch (CodeRabbit #1230)", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      mockBrowse.mockResolvedValue(fileListing);
      renderFile();
      await waitFor(() => expect(screen.getByText("vertex-sa.json")).toBeTruthy());
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "/other/" } });
      fireEvent.click(screen.getByText("vertex-sa.json"));
      const callsAtClick = mockBrowse.mock.calls.length;
      try {
        await vi.advanceTimersByTimeAsync(2000);
      } finally {
        vi.useRealTimers();
      }
      expect(mockBrowse.mock.calls.slice(callsAtClick).some((c) => String(c[0]).startsWith("/other"))).toBe(false);
      expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("/r/vertex-sa.json");
    });

    it("filter toggle off drops ext; Show hidden sends hidden=1", async () => {
      mockBrowse.mockResolvedValue(fileListing);
      renderFile();
      await waitFor(() => expect(screen.getByText("Show hidden")).toBeTruthy());
      fireEvent.click(screen.getByLabelText(/Only \.json files/));
      await waitFor(() => expect(mockBrowse.mock.calls.at(-1)?.[1]).not.toHaveProperty("ext"));
      fireEvent.click(screen.getByLabelText("Show hidden"));
      await waitFor(() => expect(mockBrowse.mock.calls.at(-1)?.[1]).toMatchObject({ hidden: true, files: true }));
    });
  });

  it("directory mode sends no files flag and lists via the picker only", async () => {
    renderDialog();
    await typePath("/r/docs");
    fireEvent.click(screen.getByText("Select"));
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith("/r/docs"));
    for (const c of mockBrowse.mock.calls) expect(c[1] ?? {}).not.toHaveProperty("files");
  });
});
