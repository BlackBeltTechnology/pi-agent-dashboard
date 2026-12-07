/**
 * Tests for PrDialog. See change: add-ai-pr-description.
 */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PrDialog } from "../worktree/PrDialog.js";

const suggestMock = vi.fn();
const createMock = vi.fn();
vi.mock("../../lib/git/git-api.js", () => ({
  suggestPrText: (a: unknown) => suggestMock(a),
  createWorktreePR: (a: unknown) => createMock(a),
}));

afterEach(() => {
  cleanup();
  suggestMock.mockReset();
  createMock.mockReset();
});

const val = (id: string) => (screen.getByTestId(id) as HTMLInputElement).value;

describe("PrDialog", () => {
  it("Suggest with AI fills the editable title and body", async () => {
    suggestMock.mockResolvedValueOnce({ available: true, title: "Add thing", body: "Does the thing." });
    render(<PrDialog cwd="/wt" onClose={() => {}} />);
    fireEvent.click(screen.getByTestId("pr-ai-suggest"));
    await waitFor(() => expect(val("pr-title")).toBe("Add thing"));
    expect(val("pr-body")).toBe("Does the thing.");
    expect(suggestMock).toHaveBeenCalledWith({ cwd: "/wt" });
    expect(createMock).not.toHaveBeenCalled(); // prefill only, never auto-submit
  });

  it("does not call the suggest endpoint on open", () => {
    render(<PrDialog cwd="/wt" onClose={() => {}} />);
    expect(suggestMock).not.toHaveBeenCalled();
  });

  it("submit sends the possibly edited title/body to the unchanged create endpoint", async () => {
    suggestMock.mockResolvedValueOnce({ available: true, title: "Add thing", body: "Body" });
    createMock.mockResolvedValueOnce({ ok: true, data: { url: "https://github.com/o/r/pull/1", pushed: false } });
    const onClose = vi.fn();
    const onResult = vi.fn();
    render(<PrDialog cwd="/wt" onClose={onClose} onResult={onResult} />);
    fireEvent.click(screen.getByTestId("pr-ai-suggest"));
    await waitFor(() => expect(val("pr-title")).toBe("Add thing"));
    fireEvent.change(screen.getByTestId("pr-title"), { target: { value: "Edited title" } });
    fireEvent.click(screen.getByTestId("pr-submit"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(createMock).toHaveBeenCalledWith({ cwd: "/wt", title: "Edited title", body: "Body" });
    expect(onResult).toHaveBeenCalled();
  });

  it("an unavailable suggestion shows a notice and leaves manual entry usable", async () => {
    suggestMock.mockResolvedValueOnce({ available: false, reason: "model_unavailable" });
    createMock.mockResolvedValueOnce({ ok: false, code: "gh_not_authed" });
    const onResult = vi.fn();
    render(<PrDialog cwd="/wt" onClose={() => {}} onResult={onResult} />);
    fireEvent.click(screen.getByTestId("pr-ai-suggest"));
    await waitFor(() => expect(screen.getByTestId("pr-suggest-unavailable")).toBeTruthy());
    fireEvent.change(screen.getByTestId("pr-title"), { target: { value: "Manual" } });
    expect((screen.getByTestId("pr-submit") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId("pr-submit"));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith({ cwd: "/wt", title: "Manual" }));
  });

  it("empty fields omit title/body so the server derives its default title", async () => {
    createMock.mockResolvedValueOnce({ ok: true, data: { url: "", pushed: false } });
    render(<PrDialog cwd="/wt" onClose={() => {}} />);
    fireEvent.click(screen.getByTestId("pr-submit"));
    await waitFor(() => expect(createMock).toHaveBeenCalledWith({ cwd: "/wt" }));
  });

  it("a failed create keeps the dialog open with the draft and an inline error", async () => {
    createMock.mockResolvedValueOnce({ ok: false, code: "gh_not_authed" });
    const onClose = vi.fn();
    const onResult = vi.fn();
    render(<PrDialog cwd="/wt" onClose={onClose} onResult={onResult} />);
    fireEvent.change(screen.getByTestId("pr-title"), { target: { value: "Keep me" } });
    fireEvent.click(screen.getByTestId("pr-submit"));
    await waitFor(() => expect(screen.getByTestId("pr-error")).toBeTruthy());
    expect(val("pr-title")).toBe("Keep me");
    expect(onClose).not.toHaveBeenCalled();
    expect(onResult).not.toHaveBeenCalled();
  });

  it("text typed while a suggestion is pending is not overwritten", async () => {
    let resolve!: (v: unknown) => void;
    suggestMock.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    render(<PrDialog cwd="/wt" onClose={() => {}} />);
    fireEvent.click(screen.getByTestId("pr-ai-suggest"));
    fireEvent.change(screen.getByTestId("pr-title"), { target: { value: "Mine" } });
    resolve({ available: true, title: "AI title", body: "AI body" });
    await waitFor(() => expect(val("pr-body")).toBe("AI body"));
    expect(val("pr-title")).toBe("Mine");
  });
});
