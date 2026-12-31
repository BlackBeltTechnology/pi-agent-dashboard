/**
 * PdfPreview: renders the document through pdfjs's `PDFViewer` component viewer
 * (continuous scroll + text layer), NOT a hand-rolled paged canvas. pdfjs is
 * mocked so the test never loads the real library. See change:
 * pdf-preview-continuous-scroll (tasks §4.1, §4.2).
 */
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../lib/api/api-context.js", () => ({ getApiBase: () => "" }));

// Capture how the pdfjs component viewer is constructed + driven.
const pdfViewerCalls: { options: Record<string, unknown> }[] = [];
const setDocumentCalls: unknown[] = [];
const linkServiceOptions: Record<string, unknown>[] = [];

vi.mock("pdfjs-dist/legacy/web/pdf_viewer.mjs", () => {
  class EventBus {}
  class PDFLinkService {
    constructor(options: Record<string, unknown>) {
      linkServiceOptions.push(options);
    }
    setViewer = vi.fn();
    setDocument = vi.fn();
  }
  class PDFViewer {
    constructor(options: Record<string, unknown>) {
      pdfViewerCalls.push({ options });
    }
    setDocument = vi.fn((doc: unknown) => setDocumentCalls.push(doc));
  }
  return { EventBus, LinkTarget: { NONE: 0, SELF: 1, BLANK: 2 }, PDFLinkService, PDFViewer };
});

// Worker `?url` import → a plain string; never loads a real worker.
vi.mock("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url", () => ({ default: "worker.js" }));

// pdf.js 6 has no `doc.destroy()`; the mock must not offer it either.
const destroy = vi.fn();
const getDocument = vi.fn(() => ({ promise: Promise.resolve({ numPages: 3, loadingTask: { destroy } }) }));

vi.mock("pdfjs-dist/legacy/build/pdf.mjs", () => ({
  version: "9.9.9",
  getDocument,
  GlobalWorkerOptions: { workerSrc: "" },
}));

import { PreviewProvenance } from "../../../lib/access-grants/preview-provenance.js";
import PdfPreview from "../PdfPreview.js";

const target = { kind: "file" as const, cwd: "/proj", path: "spec.pdf" };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  pdfViewerCalls.length = 0;
  setDocumentCalls.length = 0;
  linkServiceOptions.length = 0;
  vi.clearAllMocks();
});

describe("PdfPreview", () => {
  it("links inside the document open in a new tab (#1454)", async () => {
    render(<PdfPreview target={target} />);
    await waitFor(() => expect(linkServiceOptions).toHaveLength(1));
    expect(linkServiceOptions[0].externalLinkTarget).toBe(2);
  });

  it("continuous scroll: one scroll container with a stacked-pages viewer, no Prev/Next chrome (§4.1)", async () => {
    const { container, queryByText } = render(<PdfPreview target={target} />);

    // Exactly one absolutely-positioned scroll container holding the pdfjs viewer.
    const scrollers = container.querySelectorAll(".pdfViewerContainer");
    expect(scrollers.length).toBe(1);
    expect(scrollers[0].className).toContain("overflow-auto");
    expect(container.querySelector(".pdfViewer")).toBeTruthy();

    // No paged toolbar.
    expect(queryByText("Prev")).toBeNull();
    expect(queryByText("Next")).toBeNull();
    expect(container.textContent).not.toMatch(/Page \d+ of \d+/);

    // The document is driven into the viewer (not rendered per-page onto a canvas).
    await waitFor(() => expect(setDocumentCalls.length).toBeGreaterThan(0));
    expect(container.querySelector("canvas")).toBeNull();
  });

  it("text layer: the viewer is constructed with the text layer enabled (§4.2)", async () => {
    render(<PdfPreview target={target} />);
    await waitFor(() => expect(pdfViewerCalls.length).toBe(1));
    // textLayerMode 2 = enabled → selection + ctrl-F find.
    expect(pdfViewerCalls[0].options.textLayerMode).toBe(2);
    expect(pdfViewerCalls[0].options.container).toBeTruthy();
  });

  it("pdf.js options: versioned decoder URL, main-thread fetches, inert document content (upgrade-pdfjs-6 #E3)", async () => {
    render(<PdfPreview target={target} />);
    await waitFor(() => expect(pdfViewerCalls.length).toBe(1));
    const params = (getDocument.mock.calls as unknown as Array<[Record<string, unknown>]>)[0][0];
    expect(params.wasmUrl).toBe("/assets/pdfjs-9.9.9/wasm/");
    // Character maps for CJK text without embedded fonts (#E4).
    expect(params.cMapUrl).toBe("/assets/pdfjs-9.9.9/cmaps/");
    expect(params.useWorkerFetch).toBe(false);
    expect(params.useWasm).not.toBe(false);
    expect(pdfViewerCalls[0].options.enableAutoLinking).toBe(false);
    expect(pdfViewerCalls[0].options.scriptingManager).toBeUndefined();
  });

  it("surfaces a load failure via the error state", async () => {
    getDocument.mockImplementationOnce(() => ({
      promise: Promise.reject(new Error("boom pdf")),
    }));
    // The D2 diagnosis probe finds no refusal, so the viewer's own error shows.
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x", { status: 206 })));
    const { findByText, container } = render(<PdfPreview target={target} />);
    // The rejection is caught and surfaced as the error message.
    expect(await findByText(/boom pdf/)).toBeTruthy();
    expect(container.querySelector(".pdfViewerContainer")).toBeNull();
  });

  it("switching target tears down the previous document and mounts the new one", async () => {
    const { rerender } = render(<PdfPreview target={target} />);
    await waitFor(() => expect(pdfViewerCalls.length).toBe(1));
    // A new target re-runs the effect: the previous document is destroyed on
    // teardown (no leak / no stale-mount clobber) and a fresh viewer mounts.
    rerender(<PdfPreview target={{ ...target, path: "other.pdf" }} />);
    await waitFor(() => expect(pdfViewerCalls.length).toBe(2));
    await waitFor(() => expect(destroy).toHaveBeenCalled());
  });
});

describe("#E38 PDF is always opted out (change: surface-denial-remedy-in-previews, D2)", () => {
  const headersOf = (i: number) =>
    (getDocument.mock.calls as unknown as Array<[{ httpHeaders?: Record<string, string> }]>)[i][0].httpHeaders;

  it("pdf.js receives the empty grant header with no provider", async () => {
    render(<PdfPreview target={target} />);
    await waitFor(() => expect(getDocument).toHaveBeenCalledTimes(1));
    expect(headersOf(0)).toEqual({ "X-Pi-Grant-Channel": "" });
  });

  it("…and under operator provenance (operator-opened)", async () => {
    render(
      <PreviewProvenance autoOpened={false}>
        <PdfPreview target={target} />
      </PreviewProvenance>,
    );
    await waitFor(() => expect(getDocument).toHaveBeenCalledTimes(1));
    expect(headersOf(0)).toEqual({ "X-Pi-Grant-Channel": "" });
  });
});

describe("a failed PDF does not block the next target (step-4.5 review round 1)", () => {
  it("failed a.pdf → b.pdf mounts its document", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ success: false, error: "x", denialId: "d", subject: "/o" }), { status: 403 })),
    );
    getDocument.mockImplementationOnce(() => ({ promise: Promise.reject(new Error("refused")) }));
    const { rerender, findByTestId } = render(<PdfPreview target={target} />);
    await findByTestId("denial-notice");
    rerender(<PdfPreview target={{ ...target, path: "b.pdf" }} />);
    await waitFor(() => expect(pdfViewerCalls.length).toBe(1));
  });
});
