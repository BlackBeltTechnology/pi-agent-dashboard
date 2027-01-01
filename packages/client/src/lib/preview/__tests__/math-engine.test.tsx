/**
 * Math engine (katex + rehype-katex + stylesheet) loads on demand, once.
 * See change: shrink-client-entry-lazy-islands (tasks 2.1/2.2).
 */
import { act, render, renderHook, waitFor } from "@testing-library/react";
import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.doUnmock("rehype-katex");
  vi.doUnmock("katex");
  vi.resetModules();
  vi.restoreAllMocks();
});

describe("math-engine", () => {
  it("loadMathEngine is memoized: concurrent callers share one load", async () => {
    vi.resetModules();
    const { loadMathEngine } = await import("../math-engine.js");
    const a = loadMathEngine();
    const b = loadMathEngine();
    expect(a).toBe(b);
    const engine = await a;
    expect(typeof engine.katex.renderToString).toBe("function");
    expect(engine.rehypeKatex).toBeTruthy();
    expect(loadMathEngine()).toBe(a);
  });

  // Two installed KaTeX copies would give two sets of internal class names, and only one of them is in
  // the stylesheet. See change: upgrade-mermaid-13 (design D6).
  it.each([
    ["inline", "a^2+\\sqrt{\\frac{a}{b}}"],
    ["matrix", "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}"],
  ])("rehype-katex and katex use the same class names (%s)", async (_name, tex) => {
    const { loadMathEngine } = await import("../math-engine.js");
    const { katex, rehypeKatex } = await loadMathEngine();
    const classNames = (root: ParentNode) => [...new Set([...root.querySelectorAll("[class]")].flatMap((el) => [...el.classList]))].sort();

    const { container } = render(
      <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>{`$${tex}$`}</ReactMarkdown>,
    );
    const direct = document.createElement("div");
    direct.innerHTML = katex.renderToString(tex);

    expect(classNames(direct)).toContain("katex");
    expect(classNames(container)).toEqual(classNames(direct));
  });

  it("useMathEngine(false) never starts a load", async () => {
    vi.resetModules();
    const katexImports = vi.fn();
    vi.doMock("katex", async (importOriginal) => {
      katexImports();
      return importOriginal();
    });
    const mod = await import("../math-engine.js");
    const { result } = renderHook(() => mod.useMathEngine(false));
    await act(async () => {}); // flush effects
    expect(result.current).toBeNull();
    expect(katexImports).not.toHaveBeenCalled();
  });

  it("useMathEngine(true) returns null first, then the engine; two hooks share one engine", async () => {
    vi.resetModules();
    const mod = await import("../math-engine.js");
    const one = renderHook(() => mod.useMathEngine(true));
    const two = renderHook(() => mod.useMathEngine(true));
    expect(one.result.current).toBeNull();
    await waitFor(() => expect(one.result.current).not.toBeNull());
    await waitFor(() => expect(two.result.current).not.toBeNull());
    expect(one.result.current).toBe(two.result.current);
  });

  it("a failed load keeps the hook at null permanently, logs once, and rejects loadMathEngine", async () => {
    vi.resetModules();
    vi.doMock("rehype-katex", () => {
      throw new Error("chunk 404");
    });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const mod = await import("../math-engine.js");
    const one = renderHook(() => mod.useMathEngine(true));
    const two = renderHook(() => mod.useMathEngine(true));
    await act(async () => {
      await mod.loadMathEngine().catch(() => {});
    });
    expect(one.result.current).toBeNull();
    expect(two.result.current).toBeNull();
    await expect(mod.loadMathEngine()).rejects.toBeInstanceOf(Error);
    expect(err).toHaveBeenCalledTimes(1);
  });
});
