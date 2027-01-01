import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type React from "react";
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SessionAssetsProvider } from "../../lib/session/SessionAssetsContext.js";
import { LinkResolutionProvider } from "../chat/LinkResolutionProvider.js";
import { extractFrontmatter, formatRelativeDate, inferType } from "../preview/FrontmatterProperties.js";
import { isFencedBlockComplete, MarkdownContent, tableToMarkdown, tableToTsv } from "../preview/MarkdownContent.js";
import { ThemeProvider } from "../settings/ThemeProvider.js";
import { makeToolContext, withDefaultFileLink } from "../tool-renderers/make-tool-context.js";
import type { ToolContext } from "../tool-renderers/types.js";

// vi.hoisted so the mock (also hoisted) can reference the spy without a TDZ.
const { openLiveTarget, openUrlTarget } = vi.hoisted(() => ({ openLiveTarget: vi.fn(), openUrlTarget: vi.fn() }));
vi.mock("../split/SplitWorkspaceContext.js", () => ({
  useOptionalSplitWorkspace: () => ({ sessionId: "s1", openLiveTarget, openUrlTarget }),
}));

// Fault injection for the sanitizer (change: sanitize-untrusted-rendered-content).
// Wraps the REAL rehype-sanitize; throws only while `sanitizeFault.when` matches
// the markdown source being processed.
const sanitizeFault = vi.hoisted(() => ({ when: null as null | ((src: string) => boolean) }));
vi.mock("rehype-sanitize", async (importOriginal) => {
  const actual = await importOriginal<typeof import("rehype-sanitize")>();
  return {
    ...actual,
    default: (options: Parameters<typeof actual.default>[0]) => {
      const transform = actual.default(options);
      return (tree: Parameters<typeof transform>[0], file: { value?: unknown }) => {
        if (sanitizeFault.when?.(String(file?.value ?? ""))) throw new Error("sanitizer boom");
        return transform(tree);
      };
    },
  };
});

// Each test renders a MarkdownContent into the document; the lightbox
// portals to document.body. Cleanup unmounts both, removing any open
// modal so cross-test backdrop queries are unambiguous.
// See change: add-lightbox-to-markdown-images.
afterEach(() => {
  cleanup();
});

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-color-scheme: dark)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

function renderMd(content: string) {
  return render(<ThemeProvider><MarkdownContent content={content} /></ThemeProvider>);
}

describe("MarkdownContent — loopback link routing", () => {
  afterEach(() => openLiveTarget.mockClear());

  it("plain click on a loopback link routes to the split viewer (preventDefault)", () => {
    renderMd("[preview](http://localhost:50452/report.html)");
    const a = screen.getByText("preview").closest("a") as HTMLAnchorElement;
    const ev = fireEvent.click(a, { button: 0 });
    expect(openLiveTarget).toHaveBeenCalledWith("http://localhost:50452/report.html");
    expect(ev).toBe(false); // preventDefault → dispatchEvent returns false
  });

  it("meta-click and middle-click on a loopback link do NOT route", () => {
    renderMd("[preview](http://localhost:50452/report.html)");
    const a = screen.getByText("preview").closest("a") as HTMLAnchorElement;
    fireEvent.click(a, { metaKey: true });
    fireEvent.click(a, { button: 1 });
    expect(openLiveTarget).not.toHaveBeenCalled();
  });

  it("external link is unchanged (target=_blank, not routed)", () => {
    renderMd("[out](https://example.com/x)");
    const a = screen.getByText("out").closest("a") as HTMLAnchorElement;
    expect(a.getAttribute("target")).toBe("_blank");
    fireEvent.click(a);
    expect(openLiveTarget).not.toHaveBeenCalled();
  });

  it("credentialed host http://localhost@evil.com/ is NOT routed", () => {
    renderMd("[trap](http://localhost@evil.com/)");
    const a = screen.getByText("trap").closest("a") as HTMLAnchorElement;
    fireEvent.click(a);
    expect(openLiveTarget).not.toHaveBeenCalled();
  });
});

describe("isFencedBlockComplete — mermaid streaming gate", () => {
  const code = "graph TD; A-->B";

  it("reports incomplete while the fence is still open (streaming)", () => {
    const streaming = "```mermaid\n" + code;
    expect(isFencedBlockComplete(streaming, code)).toBe(false);
  });

  it("reports complete once the closing fence arrives", () => {
    const closed = "```mermaid\n" + code + "\n```";
    expect(isFencedBlockComplete(closed, code)).toBe(true);
  });

  it("reports complete with trailing content after the block", () => {
    const after = "```mermaid\n" + code + "\n```\n\nmore text";
    expect(isFencedBlockComplete(after, code)).toBe(true);
  });

  it("falls back to complete when code is not found verbatim", () => {
    expect(isFencedBlockComplete("unrelated content", code)).toBe(true);
  });
});

describe("MarkdownContent — prose & inline-code linkification", () => {
  // Built by the REAL production builder, not a hand-declared literal: after
  // D4b the linkification gate is `context.fileLink` presence, so a fixture
  // that omits the renderer would assert nothing about production.
  // See change: cleanup-import-cycles (D4b).
  const ctx: ToolContext = makeToolContext({ cwd: "/Users/me/repo" });
  const renderWithCtx = (content: string) =>
    render(<ThemeProvider><MarkdownContent content={content} context={ctx} /></ThemeProvider>);

  it("linkifies a path inside an inline code span", () => {
    const { container } = renderWithCtx("see `packages/client/src/FileLink.tsx` here");
    const btn = container.querySelector("button");
    expect(btn).not.toBeNull();
    expect(btn?.textContent).toBe("packages/client/src/FileLink.tsx");
  });

  it("linkifies an absolute path in prose text", () => {
    const { container } = renderWithCtx("wrote /Users/me/app.ts to disk");
    const btn = container.querySelector("button");
    expect(btn?.textContent).toBe("/Users/me/app.ts");
  });

  it("does NOT linkify inside a fenced code block", () => {
    const { container } = renderWithCtx("```ts\nimport x from 'src/foo.ts';\n```");
    // The CodeBlockWrapper renders a Copy button; assert no FileLink (a button
    // whose label is the path) is produced inside the fenced block.
    const fileLinks = Array.from(container.querySelectorAll("button")).filter((b) =>
      (b.textContent ?? "").includes("src/foo.ts"),
    );
    expect(fileLinks).toHaveLength(0);
  });

  it("does NOT double-wrap an existing markdown link anchor", () => {
    const { container } = renderWithCtx("[click](https://example.com/page)");
    const anchor = container.querySelector("a");
    expect(anchor?.getAttribute("href")).toBe("https://example.com/page");
    // The anchor element is passed through untouched (not re-tokenized).
    expect(anchor?.querySelector("button")).toBeNull();
  });

  it("renders plain (no links) when no context is supplied", () => {
    const { container } = render(
      <ThemeProvider><MarkdownContent content="wrote /Users/me/app.ts" /></ThemeProvider>,
    );
    expect(container.querySelector("button")).toBeNull();
    expect(container.textContent).toContain("/Users/me/app.ts");
  });
});

describe("MarkdownContent", () => {
  it("renders plain text as a paragraph", () => {
    const { container } = renderMd("Hello world");
    expect(container.querySelector("p")?.textContent).toBe("Hello world");
  });

  it("renders inline code with monospace styling", () => {
    const { container } = render(
      <ThemeProvider><MarkdownContent content="Use `npm install` here" /></ThemeProvider>
    );
    const code = container.querySelector("code");
    expect(code).not.toBeNull();
    expect(code?.textContent).toBe("npm install");
    expect(code?.className).toContain("font-mono");
  });

  it("renders fenced code block with syntax highlighter", () => {
    const content = "```javascript\nconst x = 42;\n```";
    const { container } = render(<ThemeProvider><MarkdownContent content={content} /></ThemeProvider>);
    // SyntaxHighlighter renders with language class
    const highlighted = container.querySelector('[class*="language-"]');
    expect(highlighted).not.toBeNull();
    expect(container.textContent).toContain("const x = 42;");
  });

  it("renders fenced code block without language", () => {
    const content = "```\nsome code\n```";
    const { container } = render(<ThemeProvider><MarkdownContent content={content} /></ThemeProvider>);
    expect(container.textContent).toContain("some code");
  });

  it("renders headings", () => {
    const { container } = renderMd("## My Heading");
    const h2 = container.querySelector("h2");
    expect(h2?.textContent).toBe("My Heading");
  });

  it("renders bold and italic", () => {
    const { container } = render(
      <ThemeProvider><MarkdownContent content="**bold** and *italic*" /></ThemeProvider>
    );
    expect(container.querySelector("strong")?.textContent).toBe("bold");
    expect(container.querySelector("em")?.textContent).toBe("italic");
  });

  it("renders unordered lists", () => {
    const content = "- item one\n- item two";
    const { container } = render(<ThemeProvider><MarkdownContent content={content} /></ThemeProvider>);
    const items = container.querySelectorAll("li");
    expect(items.length).toBe(2);
    expect(items[0].textContent).toBe("item one");
  });

  it("renders links", () => {
    const { container } = render(
      <ThemeProvider><MarkdownContent content="[click here](https://example.com)" /></ThemeProvider>
    );
    const link = container.querySelector("a");
    expect(link?.textContent).toBe("click here");
    expect(link?.getAttribute("href")).toBe("https://example.com");
  });

  it("uses div as root element to avoid nested p tags", () => {
    const { container } = renderMd("Hello world");
    const root = container.firstElementChild;
    expect(root?.tagName).toBe("DIV");
    expect(root?.className).toContain("markdown-content");
  });

  it("renders fenced code block with copy button", () => {
    const content = "```javascript\nconst x = 42;\n```";
    const { container } = render(<ThemeProvider><MarkdownContent content={content} /></ThemeProvider>);
    const copyBtn = container.querySelector('button[title="Copy code"]');
    expect(copyBtn).not.toBeNull();
    expect(copyBtn?.querySelector("svg")).not.toBeNull();
  });

  it("does not render copy button on inline code", () => {
    const { container } = render(
      <ThemeProvider><MarkdownContent content="Use `npm install` here" /></ThemeProvider>
    );
    const copyBtn = container.querySelector('button[title="Copy code"]');
    expect(copyBtn).toBeNull();
  });

  it("renders GFM table as HTML table", () => {
    const content = [
      "| Name | Age |",
      "| --- | --- |",
      "| Alice | 30 |",
      "| Bob | 25 |",
    ].join("\n");

    const { container } = render(<ThemeProvider><MarkdownContent content={content} /></ThemeProvider>);
    const table = container.querySelector("table");
    expect(table).not.toBeNull();
    const headers = container.querySelectorAll("th");
    expect(headers.length).toBe(2);
    expect(headers[0].textContent).toBe("Name");
    expect(headers[1].textContent).toBe("Age");
    const cells = container.querySelectorAll("td");
    expect(cells.length).toBe(4);
    expect(cells[0].textContent).toBe("Alice");
  });

  it("renders table with copy buttons", () => {
    const content = "| Name | Age |\n| --- | --- |\n| Alice | 30 |";
    const { container } = render(<ThemeProvider><MarkdownContent content={content} /></ThemeProvider>);
    const mdBtn = container.querySelector('button[title="Copy as Markdown"]');
    const tsvBtn = container.querySelector('button[title="Copy as TSV"]');
    expect(mdBtn).not.toBeNull();
    expect(mdBtn?.querySelector("svg")).not.toBeNull();
    expect(tsvBtn).not.toBeNull();
    expect(tsvBtn?.querySelector("svg")).not.toBeNull();
  });

  it("copies real table markdown on a single memoized render", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const content = "| Name | Age |\n| --- | --- |\n| Alice | 30 |";
    const { container } = render(<ThemeProvider><MarkdownContent content={content} /></ThemeProvider>);
    const mdBtn = container.querySelector('button[title="Copy as Markdown"]') as HTMLButtonElement;
    await act(async () => {
      fireEvent.click(mdBtn);
    });
    expect(writeText).toHaveBeenCalledWith("| Name | Age |\n| --- | --- |\n| Alice | 30 |");
  });

  it("copies real table TSV on a single memoized render", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const content = "| Name | Age |\n| --- | --- |\n| Alice | 30 |";
    const { container } = render(<ThemeProvider><MarkdownContent content={content} /></ThemeProvider>);
    const tsvBtn = container.querySelector('button[title="Copy as TSV"]') as HTMLButtonElement;
    await act(async () => {
      fireEvent.click(tsvBtn);
    });
    expect(writeText).toHaveBeenCalledWith("Name\tAge\nAlice\t30");
  });

  it("tableToMarkdown produces correct output", () => {
    const doc = document.createElement("div");
    doc.innerHTML = "<table><tr><th>Name</th><th>Age</th></tr><tr><td>Alice</td><td>30</td></tr></table>";
    const table = doc.querySelector("table") as HTMLTableElement;
    const md = tableToMarkdown(table);
    expect(md).toBe("| Name | Age |\n| --- | --- |\n| Alice | 30 |");
  });

  it("tableToTsv produces correct output", () => {
    const doc = document.createElement("div");
    doc.innerHTML = "<table><tr><th>Name</th><th>Age</th></tr><tr><td>Alice</td><td>30</td></tr></table>";
    const table = doc.querySelector("table") as HTMLTableElement;
    const tsv = tableToTsv(table);
    expect(tsv).toBe("Name\tAge\nAlice\t30");
  });

  it("renders mixed markdown content", () => {
    const content = [
      "# Title",
      "",
      "Some **bold** text with `inline code`.",
      "",
      "```typescript",
      "const x = 1;",
      "```",
      "",
      "- list item",
    ].join("\n");

    const { container } = render(<ThemeProvider><MarkdownContent content={content} /></ThemeProvider>);
    expect(container.querySelector("h1")).not.toBeNull();
    expect(container.querySelector("strong")).not.toBeNull();
    expect(container.querySelector("code")).not.toBeNull();
    expect(container.querySelector("li")).not.toBeNull();
  });

  it("strips raw HTML ref attributes before rendering", () => {
    const { container } = renderMd('<section ref="bad"><publiccheckoutpanel ref="bad">Pay</publiccheckoutpanel></section>');

    expect(container.textContent).toContain("Pay");
    expect(container.querySelector("section")?.getAttribute("ref")).toBeNull();
    // rehype-sanitize now drops the unknown custom element itself (keeping its
    // text), so no element — and no `ref` — survives.
    // See change: sanitize-untrusted-rendered-content.
    expect(container.querySelector("publiccheckoutpanel")).toBeNull();
  });

  it("renders mermaid code block as MermaidBlock instead of syntax highlighter", () => {
    const content = "```mermaid\ngraph TD; A-->B\n```";
    const { container } = render(<ThemeProvider><MarkdownContent content={content} /></ThemeProvider>);
    // Should NOT have syntax highlighter
    const highlighted = container.querySelector('[class*="language-"]');
    expect(highlighted).toBeNull();
    // Should have mermaid-related content (loading state or rendered)
    const text = container.textContent || "";
    expect(text).toMatch(/loading diagram|rendering diagram|graph TD/i);
  });

  // ASCII table fixer disabled pending refinement
  it.skip("renders ASCII box-drawing table in monospace code block", () => {
    const content = [
      "Here is a table:",
      "┌──────┬──────┐",
      "│ Name │ Type │",
      "├──────┼──────┤",
      "│ foo  │ str  │",
      "└──────┴──────┘",
    ].join("\n");

    const { container } = render(<ThemeProvider><MarkdownContent content={content} /></ThemeProvider>);
    // The table should be rendered inside a code/pre block (monospace)
    const codeBlock = container.querySelector("code");
    expect(codeBlock).not.toBeNull();
    expect(codeBlock!.textContent).toContain("┌──────┬──────┐");
    expect(codeBlock!.textContent).toContain("│ Name │ Type │");
  });

  it("does not re-render when content prop is unchanged (React.memo)", () => {
    const renderSpy = vi.fn();

    // A wrapper that forces re-renders via state, passing same content prop
    function Wrapper() {
      const [tick, setTick] = useState(0);
      renderSpy();
      return (
        <ThemeProvider>
          <MarkdownContent content="static content" />
          <button data-testid="rerender" onClick={() => setTick((t) => t + 1)}>tick</button>
        </ThemeProvider>
      );
    }

    const { getByTestId, container } = render(<Wrapper />);
    const initialHtml = container.innerHTML;
    expect(renderSpy).toHaveBeenCalledTimes(1);

    // Force parent re-render
    act(() => { getByTestId("rerender").click(); });
    expect(renderSpy).toHaveBeenCalledTimes(2); // parent re-rendered

    // Content should be identical — MarkdownContent should have been skipped by memo
    expect(container.innerHTML).toBe(initialHtml);
  });

  describe("anchor target handling", () => {
    it("renders external absolute URL with target=_blank and rel=noopener noreferrer", () => {
      const { container } = render(
        <ThemeProvider><MarkdownContent content="See [docs](https://example.com)" /></ThemeProvider>
      );
      const link = container.querySelector("a");
      expect(link).not.toBeNull();
      expect(link!.getAttribute("href")).toBe("https://example.com");
      expect(link!.getAttribute("target")).toBe("_blank");
      expect(link!.getAttribute("rel")).toBe("noopener noreferrer");
    });

    it("renders GFM autolink with target=_blank", () => {
      const { container } = render(
        <ThemeProvider><MarkdownContent content="Visit https://example.com for more." /></ThemeProvider>
      );
      const link = container.querySelector("a");
      expect(link).not.toBeNull();
      expect(link!.getAttribute("href")).toBe("https://example.com");
      expect(link!.getAttribute("target")).toBe("_blank");
      expect(link!.getAttribute("rel")).toBe("noopener noreferrer");
    });

    it("renders fragment-only link without target attribute", () => {
      const { container } = render(
        <ThemeProvider><MarkdownContent content="[top](#top)" /></ThemeProvider>
      );
      const link = container.querySelector("a");
      expect(link).not.toBeNull();
      expect(link!.getAttribute("href")).toBe("#top");
      expect(link!.getAttribute("target")).toBeNull();
    });

    it("renders same-origin relative path without target attribute", () => {
      const { container } = render(
        <ThemeProvider><MarkdownContent content="[settings](/settings)" /></ThemeProvider>
      );
      const link = container.querySelector("a");
      expect(link).not.toBeNull();
      expect(link!.getAttribute("href")).toBe("/settings");
      expect(link!.getAttribute("target")).toBeNull();
    });

    it("renders same-origin absolute URL without target attribute", () => {
      // When the href matches window.location.origin, no target should be set
      const sameOrigin = `${window.location.origin}/auth/login?return=/`;
      const { container } = render(
        <ThemeProvider><MarkdownContent content={`[login](${sameOrigin})`} /></ThemeProvider>
      );
      const link = container.querySelector("a");
      expect(link).not.toBeNull();
      expect(link!.getAttribute("href")).toBe(sameOrigin);
      expect(link!.getAttribute("target")).toBeNull();
    });

    it("preserves external-link blue styling", () => {
      const { container } = render(
        <ThemeProvider><MarkdownContent content="[docs](https://example.com)" /></ThemeProvider>
      );
      const link = container.querySelector("a");
      expect(link?.className).toContain("text-blue-400");
      expect(link?.className).toContain("hover:underline");
    });
  });

  // chat-markdown-local-images-and-math: math + image rendering
  describe("LaTeX math", () => {
    it("renders inline single-dollar math as a KaTeX node", async () => {
      const { container } = renderMd("Pythagoras: $a^2 + b^2 = c^2$.");
      await waitFor(() => expect(container.querySelector(".katex")).not.toBeNull());
    });

    it("renders display double-dollar math as katex-display when on its own line", async () => {
      // remark-math treats `$$…$$` as DISPLAY math only when it's a
      // block-level construct (preceded/followed by blank lines or at
      // the start/end of input). Inline `$$…$$` is treated as inline.
      const { container } = renderMd("$$\n\\sum_{i=0}^{n} i\n$$");
      await waitFor(() => expect(container.querySelector(".katex-display")).not.toBeNull());
    });

    it("renders \\beta as the beta glyph", async () => {
      const { container } = renderMd("$x = \\beta$");
      await waitFor(() => expect(container.querySelector(".katex")).not.toBeNull());
      // The actual rendered text should contain a beta glyph (β) somewhere
      expect(container.textContent).toMatch(/β/);
    });

    it("does NOT throw on half-formed math (throwOnError:false)", async () => {
      // Half-formed `$x = 10 +` simulates a streaming chunk before the
      // closing dollar arrives. Pre-fix this would throw a ParseError;
      // post-fix it must render without crashing.
      let view: ReturnType<typeof renderMd> | undefined;
      expect(() => {
        view = renderMd("Working: $x = 10 +");
      }).not.toThrow();
      await waitFor(() => expect(view?.container.textContent).toContain("Working"));
    });
  });

  describe("pi-asset image resolution", () => {
    function renderWithAssets(
      content: string,
      assets: Record<string, { data: string; mimeType: string }>,
    ) {
      return render(
        <ThemeProvider>
          <SessionAssetsProvider assets={assets}>
            <MarkdownContent content={content} />
          </SessionAssetsProvider>
        </ThemeProvider>,
      );
    }

    it("resolves pi-asset:<hash> against the session asset map to a data: URL", () => {
      const { container } = renderWithAssets(
        "![pic](pi-asset:abc1234567890123)",
        { abc1234567890123: { data: "AAAA", mimeType: "image/png" } },
      );
      const img = container.querySelector("img");
      expect(img).not.toBeNull();
      expect(img!.getAttribute("src")).toBe("data:image/png;base64,AAAA");
      expect(img!.getAttribute("alt")).toBe("pic");
    });

    it("renders a visible placeholder when the hash is not in the map", () => {
      const { container } = renderWithAssets("![pic](pi-asset:zzz)", {});
      // The placeholder is a <span>, not an <img>. The original alt should
      // appear in the placeholder text.
      expect(container.querySelector("img")).toBeNull();
      expect(container.textContent).toContain("pic");
      expect(container.textContent).toMatch(/loading/i);
    });

    it("falls through to default <img> for external https URLs", () => {
      const { container } = renderMd("![logo](https://example.com/logo.png)");
      const img = container.querySelector("img");
      expect(img).not.toBeNull();
      expect(img!.getAttribute("src")).toBe("https://example.com/logo.png");
    });

    it("falls through to default <img> for data: URLs", () => {
      const { container } = renderMd("![](data:image/png;base64,XXX)");
      const img = container.querySelector("img");
      expect(img).not.toBeNull();
      expect(img!.getAttribute("src")).toBe("data:image/png;base64,XXX");
    });

    it("placeholder swaps to resolved image when assets context updates", () => {
      // Re-render with the same MarkdownContent instance but a populated
      // asset map; the resolver should reactively render the image.
      const content = "![pic](pi-asset:hhh)";
      const { container, rerender } = render(
        <ThemeProvider>
          <SessionAssetsProvider assets={{}}>
            <MarkdownContent content={content} />
          </SessionAssetsProvider>
        </ThemeProvider>,
      );
      expect(container.querySelector("img")).toBeNull();
      rerender(
        <ThemeProvider>
          <SessionAssetsProvider assets={{ hhh: { data: "BBBB", mimeType: "image/jpeg" } }}>
            <MarkdownContent content={content} />
          </SessionAssetsProvider>
        </ThemeProvider>,
      );
      const img = container.querySelector("img");
      expect(img).not.toBeNull();
      expect(img!.getAttribute("src")).toBe("data:image/jpeg;base64,BBBB");
    });
  });

  // chat-markdown-local-images-and-math → add-lightbox-to-markdown-images:
  // every successfully-rendered <img> should be clickable to open the
  // shared <ImageLightbox> with the same src/alt.
  describe("click-to-open lightbox on markdown images", () => {
    function findLightboxBackdrop(): HTMLElement | null {
      // ImageLightbox renders the backdrop with data-testid="lightbox-backdrop"
      // via DialogPortal at document.body, NOT inside our render container.
      return document.querySelector('[data-testid="lightbox-backdrop"]');
    }

    function expectNoLightbox() {
      expect(findLightboxBackdrop()).toBeNull();
    }

    afterEachCleanupOpenLightboxes();

    it("clicking a resolved pi-asset image opens the lightbox", () => {
      const { container } = render(
        <ThemeProvider>
          <SessionAssetsProvider assets={{ abc: { data: "AAAA", mimeType: "image/png" } }}>
            <MarkdownContent content="![pic](pi-asset:abc)" />
          </SessionAssetsProvider>
        </ThemeProvider>,
      );
      expectNoLightbox();
      const img = container.querySelector("img")!;
      expect(img.className).toMatch(/cursor-pointer/);
      fireEvent.click(img);
      const backdrop = findLightboxBackdrop();
      expect(backdrop).not.toBeNull();
      const modalImg = backdrop!.querySelector("img");
      expect(modalImg).not.toBeNull();
      expect(modalImg!.getAttribute("src")).toBe("data:image/png;base64,AAAA");
      expect(modalImg!.getAttribute("alt")).toBe("pic");
    });

    it("clicking an external URL image opens the lightbox with the URL verbatim", () => {
      const { container } = renderMd("![logo](https://example.com/logo.png)");
      expectNoLightbox();
      const img = container.querySelector("img")!;
      expect(img.className).toMatch(/cursor-pointer/);
      fireEvent.click(img);
      const modalImg = findLightboxBackdrop()!.querySelector("img")!;
      expect(modalImg.getAttribute("src")).toBe("https://example.com/logo.png");
      expect(modalImg.getAttribute("alt")).toBe("logo");
    });

    it("clicking an inline data: image opens the lightbox with the data URL verbatim", () => {
      const { container } = renderMd("![inline](data:image/png;base64,XXX)");
      const img = container.querySelector("img")!;
      fireEvent.click(img);
      const modalImg = findLightboxBackdrop()!.querySelector("img")!;
      expect(modalImg.getAttribute("src")).toBe("data:image/png;base64,XXX");
    });

    it("unresolved pi-asset placeholder is NOT clickable / does not open the lightbox", () => {
      const { container } = render(
        <ThemeProvider>
          <SessionAssetsProvider assets={{}}>
            <MarkdownContent content="![pic](pi-asset:zzz)" />
          </SessionAssetsProvider>
        </ThemeProvider>,
      );
      // No <img> at all on the unresolved branch (it renders a <span>).
      expect(container.querySelector("img")).toBeNull();
      const placeholder = container.querySelector("span");
      expect(placeholder).not.toBeNull();
      // Clicking the placeholder is a no-op for the lightbox machinery.
      fireEvent.click(placeholder!);
      expectNoLightbox();
    });

    it("click stops propagation so a wrapping link does not navigate", () => {
      // [![alt](src)](href) — markdown image inside a link.
      const parentClick = vi.fn();
      const { container } = render(
        <ThemeProvider>
          <div onClick={parentClick}>
            <MarkdownContent content="[![logo](https://example.com/x.png)](https://example.com/page)" />
          </div>
        </ThemeProvider>,
      );
      const img = container.querySelector("img")!;
      fireEvent.click(img);
      // The lightbox opened…
      expect(findLightboxBackdrop()).not.toBeNull();
      // …and the parent click handler was NOT invoked because of
      // stopPropagation in PiAssetImg's onClick.
      expect(parentClick).not.toHaveBeenCalled();
    });
  });

  /** Close any open lightbox modals between tests so backdrop queries from
   *  the previous test don't bleed into the next. */
  function afterEachCleanupOpenLightboxes() {
    return undefined; // afterEach is registered at module-load below
  }

  // ASCII table fixer disabled pending refinement
  it.skip("renders mixed ASCII table and normal markdown correctly", () => {
    const content = [
      "Some **bold** text.",
      "",
      "┌───┬───┐",
      "│ A │ B │",
      "└───┴───┘",
      "",
      "More text.",
    ].join("\n");

    const { container } = render(<ThemeProvider><MarkdownContent content={content} /></ThemeProvider>);
    expect(container.querySelector("strong")).not.toBeNull();
    const codeBlock = container.querySelector("code");
    expect(codeBlock).not.toBeNull();
    expect(codeBlock!.textContent).toContain("│ A │ B │");
  });
});

// fix-markdown-preview-relative-images: local image src rewrite via imageBase.
describe("MarkdownContent — local image base rewrite", () => {
  function renderBase(
    content: string,
    imageBase?: { cwd: string; dir: string },
    assets: Record<string, { data: string; mimeType: string }> = {},
  ) {
    return render(
      <ThemeProvider>
        <SessionAssetsProvider assets={assets}>
          <MarkdownContent content={content} imageBase={imageBase} />
        </SessionAssetsProvider>
      </ThemeProvider>,
    );
  }

  it("#E6 resolves pi-asset FIRST even when imageBase is set (data URL, not raw endpoint)", () => {
    const { container } = renderBase(
      "![pic](pi-asset:abc1234567890123)",
      { cwd: "/w", dir: "/w/docs" },
      { abc1234567890123: { data: "AAAA", mimeType: "image/png" } },
    );
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(img.getAttribute("src")).not.toContain("/api/file/raw");
  });

  it("#E7 renders verbatim when no imageBase provider is present", () => {
    const { container } = renderBase("![a](hero.png)");
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("hero.png");
  });

  it("#E11 chat surface (no imageBase) leaves a relative src verbatim", () => {
    const { container } = renderBase("![a](p.png)");
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("p.png");
  });

  it("rewrites a relative src to /api/file/raw when imageBase is set", () => {
    const { container } = renderBase("![a](p.png)", { cwd: "/w", dir: "/w/docs" });
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/api/file/raw?cwd=%2Fw&path=%2Fw%2Fdocs%2Fp.png");
  });

  it("#F1 a rewritten image that errors swaps to a neutral placeholder (img unmounted, no reserve leak)", () => {
    const { container } = renderBase("![a](p.png)", { cwd: "/w", dir: "/w/docs" });
    const img = container.querySelector("img")!;
    expect(img.style.minHeight).toBe("6rem"); // reserved pre-decode
    fireEvent.error(img);
    expect(container.querySelector("img")).toBeNull(); // unmounted → reserve dies with it
    expect(container.textContent).toMatch(/couldn.t load image/i);
  });

  it("#F2 a verbatim (no-imageBase) image that errors keeps NO placeholder and still opens the lightbox", () => {
    const { container } = renderBase("![logo](https://example.com/logo.png)");
    const img = container.querySelector("img")!;
    fireEvent.error(img);
    // No placeholder swap on the verbatim branch — the broken img stays.
    expect(container.querySelector("img")).not.toBeNull();
    expect(container.textContent).not.toMatch(/couldn.t load image/i);
    fireEvent.click(container.querySelector("img")!);
    expect(document.querySelector('[data-testid="lightbox-backdrop"]')).not.toBeNull();
  });
});

describe("extractFrontmatter", () => {
  it("returns raw + body for a leading block", () => {
    const r = extractFrontmatter("---\ntitle: X\n---\n\n# Heading");
    expect(r).not.toBeNull();
    expect(r!.raw).toBe("title: X");
    expect(r!.body.trim()).toBe("# Heading");
  });

  it("returns null when there is no leading block", () => {
    expect(extractFrontmatter("# Heading\n\nbody")).toBeNull();
  });

  it("ignores a mid-document --- (thematic break)", () => {
    expect(extractFrontmatter("# Heading\n\n---\n\nmore")).toBeNull();
  });

  it("tolerates CRLF and trailing space on the closing fence", () => {
    const r = extractFrontmatter("---\r\na: 1\r\n--- \r\nbody");
    expect(r).not.toBeNull();
    expect(r!.raw).toBe("a: 1");
  });
});

describe("inferType", () => {
  it("classifies primitives and shapes", () => {
    expect(inferType(null)).toBe("empty");
    expect(inferType("")).toBe("empty");
    expect(inferType(true)).toBe("bool");
    expect(inferType(42)).toBe("num");
    expect(inferType([1, 2])).toBe("list");
    expect(inferType({ a: 1 })).toBe("obj");
    expect(inferType("https://x.com")).toBe("link");
    expect(inferType("2026-06-20")).toBe("date");
    expect(inferType(new Date())).toBe("date");
    expect(inferType("short")).toBe("text");
    expect(inferType("x".repeat(80))).toBe("para");
  });
});

describe("formatRelativeDate", () => {
  const now = new Date("2026-06-27T00:00:00Z");
  it("formats past dates", () => {
    expect(formatRelativeDate("2026-06-20", now)).toBe("7 days ago");
  });
  it("formats future dates", () => {
    expect(formatRelativeDate("2026-09-25", now)).toMatch(/in 3 months/);
  });
  it("returns null for unparseable input", () => {
    expect(formatRelativeDate("not-a-date", now)).toBeNull();
  });
});

describe("MarkdownContent — frontmatter rendering", () => {
  const fm = (extra = "") =>
    `---\ntitle: Hello\nstatus: draft\nversion: 1.2\ntags:\n  - a\n  - b\npublished: true\nupdated: 2026-06-20\nmetadata:\n  author: me\nsite: https://example.com${extra}\n---\n\n# Body Heading\n\nSome text.`;

  function renderFm(content: string, frontmatter?: "hide" | "properties") {
    return render(
      <ThemeProvider>
        <MarkdownContent content={content} frontmatter={frontmatter} />
      </ThemeProvider>,
    );
  }

  it("does not mangle the body (hide)", () => {
    const { container } = renderFm("---\ntitle: X\n---\n\n# Heading", "hide");
    const h1 = container.querySelector("h1");
    expect(h1?.textContent).toBe("Heading");
    expect(container.querySelectorAll("hr").length).toBe(0);
    expect(container.textContent).not.toContain("title: X");
  });

  it("default prop hides frontmatter (no panel)", () => {
    const { queryByText, container } = renderFm("---\ntitle: X\n---\n\n# Heading");
    expect(queryByText("Properties")).toBeNull();
    expect(container.textContent).not.toContain("title: X");
  });

  it("properties mode renders a collapsed panel with field count, expands on click", () => {
    const { getByText, queryByText } = renderFm(fm(), "properties");
    expect(getByText("Properties")).toBeTruthy();
    expect(getByText(/8 fields/)).toBeTruthy();
    // collapsed: rows not visible
    expect(queryByText("title")).toBeNull();
    fireEvent.click(getByText("Properties"));
    expect(getByText("title")).toBeTruthy();
  });

  it("renders typed values: number monospace, chips, bool, date with relative suffix", () => {
    const { getByText, container } = renderFm(fm(), "properties");
    fireEvent.click(getByText("Properties"));
    // number monospace
    const num = getByText("1.2");
    expect(num.className).toMatch(/font-mono/);
    // chips
    expect(getByText("a")).toBeTruthy();
    expect(getByText("b")).toBeTruthy();
    // boolean
    expect(getByText("true")).toBeTruthy();
    // date with relative suffix
    expect(container.textContent).toMatch(/2026-06-20/);
    expect(container.textContent).toMatch(/ago/);
  });

  it("promotes status to a colored badge", () => {
    const { getByText } = renderFm(fm(), "properties");
    fireEvent.click(getByText("Properties"));
    const badge = getByText("draft");
    expect(badge.className).toMatch(/border/);
    expect(badge.querySelector("span")).not.toBeNull();
  });

  it("renders a nested object as a sub-grid", () => {
    const { getByText } = renderFm(fm(), "properties");
    fireEvent.click(getByText("Properties"));
    expect(getByText("author")).toBeTruthy();
    expect(getByText("me")).toBeTruthy();
  });

  it("degrades malformed YAML to a warning banner without breaking the body", () => {
    const bad = "---\nthis: : : not valid\n  - broken\n---\n\n# Body Heading";
    const { getByText, container } = renderFm(bad, "properties");
    fireEvent.click(getByText("Properties"));
    expect(getByText(/Invalid YAML/)).toBeTruthy();
    expect(container.querySelector("h1")?.textContent).toBe("Body Heading");
  });

  it("renders no panel when there is no frontmatter (properties mode)", () => {
    const { queryByText, container } = renderFm("# Just a heading\n\ntext", "properties");
    expect(queryByText("Properties")).toBeNull();
    expect(container.querySelector("h1")?.textContent).toBe("Just a heading");
  });
});

/**
 * test-plan #F3 — D4b must not silently drop file-mention linkification.
 *
 * The renderer is injected on `ToolContext` and the field is OPTIONAL (it must
 * be — `ToolContext` is re-exported from `chat-embed` as a published surface),
 * so a production builder that forgets to attach it produces plain text with NO
 * type error and NO cycle-probe signal. That is the single highest-value risk
 * in the change, and this is its only oracle.
 *
 * Critically, these assert against the REAL builders (`makeToolContext`,
 * `withDefaultFileLink`) rather than hand-declared fixtures. A fixture carrying
 * `fileLink` would only prove `MarkdownContent` honours the field — it would
 * stay green through the exact regression this test exists to catch.
 *
 * See change: cleanup-import-cycles (D4b).
 */
describe("D4b: linkification survives at every real context builder", () => {
  const positions: Array<[string, string]> = [
    ["prose", "wrote /Users/me/app.ts to disk"],
    ["list item", "- wrote /Users/me/app.ts to disk"],
    ["inline code", "see `/Users/me/app.ts` here"],
  ];

  // The two production construction shapes: App.tsx (with cwd) and main.tsx's
  // ToolCallStepPrimitive (cwd-less). Both must route through makeToolContext.
  const builders: Array<[string, ToolContext]> = [
    ["App.tsx shape (with cwd)", makeToolContext({ cwd: "/Users/me/repo", sessionId: "s1" })],
    ["main.tsx shape (cwd-less)", makeToolContext({ sessionId: "s1" })],
    // An external embedder builds a bare ToolContext by hand; ChatView merges
    // the default into it. Modelled here by the merge helper ChatView calls.
    ["bare embedder context via ChatView merge", withDefaultFileLink({ sessionId: "s1" })],
  ];

  for (const [builderName, context] of builders) {
    for (const [positionName, content] of positions) {
      it(`links a file mention in ${positionName} for the ${builderName}`, () => {
        const { container } = render(
          <ThemeProvider>
            <MarkdownContent content={content} context={context} />
          </ThemeProvider>,
        );
        const btn = Array.from(container.querySelectorAll("button")).find((b) =>
          (b.textContent ?? "").includes("/Users/me/app.ts"),
        );
        expect(btn, `${builderName} / ${positionName}`).toBeTruthy();
      });
    }
  }

  it("every production builder actually attaches fileLink", () => {
    for (const [name, context] of builders) {
      expect(context.fileLink, name).toBeTypeOf("function");
    }
  });

  it("still renders plain text when no context is supplied at all", () => {
    const { container } = render(
      <ThemeProvider><MarkdownContent content="wrote /Users/me/app.ts" /></ThemeProvider>,
    );
    expect(container.querySelector("button")).toBeNull();
    expect(container.textContent).toContain("/Users/me/app.ts");
  });
});

/**
 * Render identity: an unchanged markdown tree must keep its DOM node identity
 * across a fresh-but-equivalent `ToolContext`, so a browser Selection anchored
 * in it survives background session churn.
 *
 * The failure mode this guards: a per-render inline `components={{...}}` object
 * gives `p`/`code`/`a`/`table` a NEW component type on every render, so React
 * unmounts and recreates the DOM and any anchored selection collapses.
 * See change: fix-long-session-ux-degradation (D6).
 */
describe("MarkdownContent — DOM identity under context churn", () => {
  const IDENTITY_MD = [
    "A paragraph with `inline-code` inside it.",
    "",
    "[a link](https://example.com/x)",
    "",
    "| Name | Age |",
    "| --- | --- |",
    "| Alice | 30 |",
  ].join("\n");

  // A fresh but EQUIVALENT context on every click — exactly what a background
  // session event used to hand the selected transcript before D7's narrowing.
  function ContextSwapHarness({ content }: { content: string }) {
    const [ctx, setCtx] = useState<ToolContext>(() => makeToolContext({ cwd: "/Users/me/repo" }));
    return (
      <ThemeProvider>
        <MarkdownContent content={content} context={ctx} />
        <button data-testid="swap-context" onClick={() => setCtx(makeToolContext({ cwd: "/Users/me/repo" }))}>
          swap
        </button>
      </ThemeProvider>
    );
  }

  it("#F9 keeps paragraph, inline-code, link and table nodes identical across a fresh equivalent context", () => {
    const { container, getByTestId } = render(<ContextSwapHarness content={IDENTITY_MD} />);

    const before = {
      p: container.querySelector("p"),
      code: container.querySelector("code"),
      a: container.querySelector("a"),
      table: container.querySelector("table"),
    };
    expect(before.p, "paragraph rendered").not.toBeNull();
    expect(before.code, "inline code rendered").not.toBeNull();
    expect(before.a, "link rendered").not.toBeNull();
    expect(before.table, "table rendered").not.toBeNull();

    act(() => {
      getByTestId("swap-context").click();
    });

    expect(container.querySelector("p"), "paragraph node replaced").toBe(before.p);
    expect(container.querySelector("code"), "inline-code node replaced").toBe(before.code);
    expect(container.querySelector("a"), "link node replaced").toBe(before.a);
    expect(container.querySelector("table"), "table node replaced").toBe(before.table);
  });

  it("#P2 a sustained ~60/s burst of fresh equivalent contexts mutates zero child lists in the markdown subtree", async () => {
    const CHURN_MD = IDENTITY_MD;

    function ChurnHarness() {
      const [tick, setTick] = useState(0);
      // Fresh context every render: the background-event shape. `tick` only
      // exists to drive re-renders from the test.
      const ctx = makeToolContext({ cwd: "/Users/me/repo" });
      return (
        <ThemeProvider>
          <MarkdownContent content={CHURN_MD} context={ctx} />
          <button data-testid="churn" onClick={() => setTick((t) => t + 1)}>
            churn
          </button>
        </ThemeProvider>
      );
    }

    const { container, getByTestId } = render(<ChurnHarness />);
    const root = container.querySelector(".markdown-content") as HTMLElement;
    expect(root).not.toBeNull();

    const records: MutationRecord[] = [];
    const observer = new MutationObserver((batch) => {
      records.push(...batch);
    });
    observer.observe(root, { childList: true, subtree: true });

    // ~60/s for >= 2 s of a simulated background stream: 130 fresh-but-
    // equivalent-context re-renders (130 / 60 Hz ≈ 2.2 s). Driven synchronously
    // rather than at a real 16 ms cadence — the invariant under test is DOM
    // node identity across context churn, which is wall-clock independent, and
    // a real-timer soak is exactly the flaky fixed-tick barrier the suite guard
    // bans. See change: fix-long-session-ux-degradation (P2).
    for (let i = 0; i < 130; i++) {
      await act(async () => {
        getByTestId("churn").click();
      });
    }
    // Drain the MutationObserver's microtask queue before disconnecting.
    await act(async () => {});
    observer.disconnect();

    const childListMutations = records.filter((r) => r.type === "childList");
    expect(childListMutations).toHaveLength(0);
  });

  it("#F10 renders provider-less and outside any context prop without throwing, degrading file mentions to plain text", () => {
    const { container } = render(
      <ThemeProvider>
        <MarkdownContent content={"wrote /Users/me/app.ts to disk"} />
      </ThemeProvider>,
    );
    // Inert default: no fileLink → plain text, no linkified button.
    expect(container.querySelector("button")).toBeNull();
    expect(container.querySelector("p")?.textContent).toBe("wrote /Users/me/app.ts to disk");
  });
});

// Regression guards: a fresh imageBase identity defeats React.memo (matching
// production), so these only stay green while `components` identity is stable.
// See change: fix-markdown-remount-storm (test-plan E23, F4, F5, F8).
describe("MarkdownContent override identity under memo-defeating re-render", () => {
  const md = "Para with `inline` code.\n\n- item with `code`\n\n| a | b |\n|---|---|\n| 1 | 2 |\n";
  function Harness({ ctx }: { ctx?: ToolContext }) {
    const [, setTick] = useState(0);
    return (
      <ThemeProvider>
        <MarkdownContent content={md} context={ctx} imageBase={{ cwd: "/w", dir: "/w" }} />
        <button data-testid="tick" onClick={() => setTick((t) => t + 1)}>t</button>
      </ThemeProvider>
    );
  }

  for (const withCtx of [false, true]) {
    it(`keeps table/p/li/inline-code DOM nodes (fileLink context: ${withCtx})`, () => {
      const ctx = withCtx ? withDefaultFileLink(makeToolContext({ cwd: "/w" })) : undefined;
      const { container, getByTestId } = render(<Harness ctx={ctx} />);
      const sel = "table, p, li, code";
      const before = [...container.querySelectorAll(sel)];
      expect(before.length).toBeGreaterThan(3);
      act(() => getByTestId("tick").click());
      const after = [...container.querySelectorAll(sel)];
      expect(after.length).toBe(before.length);
      after.forEach((n, i) => expect(n).toBe(before[i]));
    });
  }
});

// ── Untrusted-content sanitization ─────────────────────────────────────────
// See change: sanitize-untrusted-rendered-content (test-plan E1–E14, F1, X1).
describe("MarkdownContent — untrusted content sanitization", () => {
  function renderWith(
    content: string,
    opts: { assets?: Record<string, { data: string; mimeType: string }>; imageBase?: { cwd: string; dir: string } } = {},
  ) {
    return render(
      <ThemeProvider>
        <SessionAssetsProvider assets={opts.assets ?? {}}>
          <MarkdownContent content={content} imageBase={opts.imageBase} />
        </SessionAssetsProvider>
      </ThemeProvider>,
    );
  }

  afterEach(() => {
    sanitizeFault.when = null;
  });

  it("#E1 neutralizes javascript: links in every spelling", () => {
    const before = window.location.href;
    const { container } = renderMd(
      [
        "[x](javascript:alert(document.domain))",
        "[y]( JaVaScRiPt:alert(1))",
        '<a href="java&#x09;script:alert(1)">z</a>',
      ].join("\n\n"),
    );
    const anchors = Array.from(container.querySelectorAll("a"));
    expect(anchors.length).toBe(3);
    for (const a of anchors) {
      fireEvent.click(a);
      expect(a.hasAttribute("href")).toBe(false);
      expect(a.className).not.toContain("text-blue-400");
    }
    expect(window.location.href).toBe(before);
  });

  it("#E2 removes iframe srcdoc", () => {
    const w = window as unknown as { __pwned?: number };
    const { container } = renderMd('<iframe srcdoc="<script>window.__pwned=1</script>"></iframe>');
    expect(container.querySelector("iframe")).toBeNull();
    expect(w.__pwned).toBeUndefined();
  });

  it("#E3 removes active elements/attributes without leaking their text", () => {
    const { container } = renderMd(
      [
        "a<style>p{}</style>b",
        '<object data="x">fb</object>',
        '<embed src="x">',
        '<svg><a xlink:href="javascript:alert(1)">s</a></svg>',
        '<picture>pt<source srcset="https://evil.example/t.png"></picture>',
        '<div style="position:fixed;inset:0">o</div>',
        '<img src="x" onerror="window.__pwned=1">',
        '<p onclick="alert(1)">c</p>',
      ].join("\n\n"),
    );
    for (const sel of ["style", "object", "embed", "svg", "picture", "source"]) {
      expect(container.querySelector(sel), sel).toBeNull();
    }
    for (const el of Array.from(container.querySelectorAll("*"))) {
      // `img` carries the app's own min-height reservation (PiAssetImg), not author CSS.
      if (el.tagName !== "IMG") expect(el.hasAttribute("style")).toBe(false);
      expect(el.hasAttribute("srcset")).toBe(false);
      expect(el.hasAttribute("xlink:href")).toBe(false);
      expect(el.getAttributeNames().filter((n) => n.startsWith("on"))).toEqual([]);
    }
    const text = container.textContent ?? "";
    for (const kept of ["ab", "o", "c"]) expect(text).toContain(kept);
    for (const gone of ["p{}", "fb", "pt"]) expect(text).not.toContain(gone);
  });

  it("#E4 restricts data: URLs to images", () => {
    const { container } = renderMd("![ok](data:image/png;base64,AAAA)\n\n[bad](data:text/html,<script>alert(1)</script>)");
    expect(container.querySelector("img")?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(screen.getByText("bad").closest("a")?.hasAttribute("href")).toBe(false);
  });

  it("#E5 drops upper-case / unknown-scheme image sources", () => {
    const { container } = renderMd(
      [
        '<img src="DATA:TEXT/HTML,x">',
        '<img src="JAVASCRIPT:alert(1)">',
        "![u](HTTP://example.com/u.png)",
        "![c](photo:1.png)",
      ].join("\n\n"),
    );
    const imgs = Array.from(container.querySelectorAll("img"));
    expect(imgs.length).toBe(4);
    for (const img of imgs) expect(img.hasAttribute("src")).toBe(false);
  });

  it("#E6 prevents DOM clobbering via id/name", () => {
    const { container } = renderMd('<img name="getElementById" id="config">');
    const img = container.querySelector("img")!;
    expect(img.hasAttribute("id")).toBe(false);
    expect(img.hasAttribute("name")).toBe(false);
    expect(typeof document.getElementById).toBe("function");
  });

  it("#E7 keeps footnotes working", () => {
    const { container } = renderMd("Text[^1]\n\n[^1]: Note");
    expect(container.querySelector('a[href="#user-content-fn-1"]')).not.toBeNull();
    expect(container.querySelector("#user-content-fn-1")).not.toBeNull();
    expect(container.querySelector("#footnote-label")).not.toBeNull();
    for (const el of Array.from(container.querySelectorAll("[id]"))) {
      expect(el.id.startsWith("user-content-user-content-")).toBe(false);
    }
  });

  it("#E8 preserves legitimate content", async () => {
    const md = [
      "Inline $a^2$ math.",
      "",
      "$$",
      "\\sum_i i",
      "$$",
      "",
      "| h1 | h2 |",
      "| -- | -- |",
      "| a | b |",
      "",
      "- [ ] task",
      "",
      "Foot[^1]",
      "",
      "[^1]: Note",
      "",
      "<details><summary>S</summary>",
      "",
      "body",
      "",
      "</details>",
      "",
      "<kbd>K</kbd>",
      "",
      "```ts",
      "const a = 1;",
      "```",
      "",
      "```mermaid",
      "graph TD; A-->B",
      "```",
      "",
      "[l1](http://localhost:8000/x) [l2](./a.md) [l3](#top)",
      "",
      "![i1](pi-asset:abc) ![i2](blob:http://localhost/1) ![i3](data:image/png;base64,AAAA) ![i4](https://example.com/a.png)",
    ].join("\n");
    const { container } = renderWith(md, { assets: { abc: { data: "AAAA", mimeType: "image/png" } } });
    await waitFor(() => expect(container.querySelector(".katex-display")).not.toBeNull());
    expect(container.querySelector(".katex")).not.toBeNull();
    for (const sel of ["table", 'input[type="checkbox"]', "details", "kbd"]) {
      expect(container.querySelector(sel), sel).not.toBeNull();
    }
    expect(container.textContent).toMatch(/const a = 1/);
    // Mermaid renders in jsdom since 13, so the diagram itself can be checked.
    await waitFor(() => expect(container.querySelector(".mermaid-diagram svg")?.textContent).toBe("AB"));
    expect(screen.getByText("l1").closest("a")?.getAttribute("href")).toBe("http://localhost:8000/x");
    expect(screen.getByText("l2").closest("a")?.getAttribute("href")).toBe("./a.md");
    expect(screen.getByText("l3").closest("a")?.getAttribute("href")).toBe("#top");
    const srcs = Array.from(container.querySelectorAll("img")).map((i) => i.getAttribute("src"));
    expect(srcs).toEqual([
      "data:image/png;base64,AAAA",
      "blob:http://localhost/1",
      "data:image/png;base64,AAAA",
      "https://example.com/a.png",
    ]);
  });

  it("#E11 math survives next to blank-line HTML; inline vs display classification", async () => {
    const { container } = renderMd(
      "<details>\n\n<summary>Theorem</summary>\n\n$\\forall n \\geq 0$\n\n</details>\n\nInline $a^2$ here.\n\n$$\nx\n$$",
    );
    await waitFor(() => expect(container.querySelector("details .katex")).not.toBeNull());
    const inline = Array.from(container.querySelectorAll(".katex")).filter((k) => !k.closest(".katex-display"));
    expect(inline.length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector(".katex-display .katex")).not.toBeNull();
  });

  it("#E12 a non-image registered asset renders the placeholder, never a data:text/html img", () => {
    const { container } = renderWith("![pic](pi-asset:abc)", {
      assets: { abc: { data: "PHNjcmlwdD4=", mimeType: "text/html" } },
    });
    expect(container.querySelector('img[src^="data:text/html"]')).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("pic");
  });

  it("#E13 a dropped-scheme image has no src and is not clickable", () => {
    const { container } = renderMd("![x](data:text/html;base64,AAAA)");
    const img = container.querySelector("img")!;
    expect(img.hasAttribute("src")).toBe(false);
    fireEvent.click(img);
    expect(document.querySelector('[data-testid="lightbox-backdrop"]')).toBeNull();
  });

  it("#E14 non-local schemes are not rewritten to /api/file/raw", () => {
    const { container } = renderWith("![a](file:///x.png)\n\n![b](cid:x)\n\n![c](pi-asset:abc)", {
      imageBase: { cwd: "/w", dir: "/w/doc" },
      assets: { abc: { data: "AAAA", mimeType: "image/png" } },
    });
    const imgs = Array.from(container.querySelectorAll("img"));
    expect(imgs.length).toBe(3);
    for (const img of imgs) expect(img.getAttribute("src") ?? "").not.toContain("/api/file/raw");
    expect(imgs[0].hasAttribute("src")).toBe(false);
    expect(imgs[1].hasAttribute("src")).toBe(false);
    expect(imgs[2].getAttribute("src")).toMatch(/^data:image\/png/);
  });

  it("#X1 a sanitizer throw shows the source as plain text, never the raw tree", () => {
    sanitizeFault.when = () => true;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { container } = renderMd("Hi <img src=x onerror=alert(1)>");
      expect(container.querySelector("img")).toBeNull();
      expect(container.textContent).toContain("Hi <img src=x onerror=alert(1)>");
    } finally {
      spy.mockRestore();
    }
  });

  it("#F1 the boundary recovers when the content changes; siblings are untouched", () => {
    sanitizeFault.when = (src) => src === "A <b>x</b>";
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const Pair = ({ s2 }: { s2: string }) => (
        <ThemeProvider>
          <div data-testid="s1">
            <MarkdownContent content="stable" />
          </div>
          <div data-testid="s2">
            <MarkdownContent content={s2} />
          </div>
        </ThemeProvider>
      );
      const { rerender } = render(<Pair s2="A <b>x</b>" />);
      const s1p = screen.getByTestId("s1").querySelector("p");
      expect(screen.getByTestId("s2").querySelector("b")).toBeNull();
      expect(screen.getByTestId("s2").textContent).toContain("A <b>x</b>");
      rerender(<Pair s2="A **y**" />);
      expect(screen.getByTestId("s2").querySelector("strong")?.textContent).toBe("y");
      expect(screen.getByTestId("s1").querySelector("p")).toBe(s1p);
    } finally {
      spy.mockRestore();
    }
  });
});

// rich-chat-links: web anchors (provider icon, pane routing) and relative anchors (file links).
describe("MarkdownContent — web anchors in the transcript (#E8, #E23)", () => {
  afterEach(() => {
    openLiveTarget.mockClear();
    openUrlTarget.mockClear();
  });
  const GH = "https://github.com/o/r/pull/123";
  const renderIn = (content: string, transcript: boolean, ctx?: ToolContext) => {
    const md = <MarkdownContent content={content} context={ctx} />;
    return render(<ThemeProvider>{transcript ? <LinkResolutionProvider>{md}</LinkResolutionProvider> : md}</ThemeProvider>);
  };

  it("authored text keeps its words and gains the provider icon", () => {
    const { container } = renderIn(`[the fix](${GH})`, true);
    const a = container.querySelector("a")!;
    expect(a.textContent).toBe("the fix");
    expect(a.querySelector("svg[data-link-icon]")).not.toBeNull();
    expect(a.hasAttribute("data-copy-text")).toBe(false);
  });

  it("an autolink is shortened to the label, keeping the full URL as copy text", () => {
    const { container } = renderIn(`<${GH}>`, true);
    const a = container.querySelector("a")!;
    expect(a.textContent).toBe("o/r#123");
    expect(a.getAttribute("data-copy-text")).toBe(GH);
    expect(a.getAttribute("title")).toBe(GH);
    expect(a.querySelector("svg[data-link-icon]")).not.toBeNull();
  });

  it("a transcript web anchor is one no-wrap pill, authored text and autolink alike (render-web-links-as-pill)", () => {
    for (const md of [`[the fix](${GH})`, `<${GH}>`]) {
      const { container, unmount } = renderIn(md, true);
      const a = container.querySelector("a")!;
      expect(a.className).toContain("whitespace-nowrap");
      expect(a.className).toContain("rounded-full");
      expect(a.querySelector("[data-web-link-label]")?.className).toContain("truncate");
      unmount();
    }
    const { container } = renderIn(`<${GH}>`, false);
    expect(container.querySelector("a")!.className).not.toContain("rounded-full");
    expect(container.querySelector("[data-web-link-label]")).toBeNull();
  });

  it("outside the transcript the anchor is unchanged: text = URL, no icon", () => {
    const { container } = renderIn(`<${GH}>`, false);
    const a = container.querySelector("a")!;
    expect(a.textContent).toBe(GH);
    expect(a.querySelector("svg")).toBeNull();
    expect(a.hasAttribute("data-copy-text")).toBe(false);
  });

  it("a plain click on an external anchor in the pane's own session opens it in the pane", () => {
    const ctx = makeToolContext({ sessionId: "s1" });
    const { container } = renderIn("[out](https://example.com/x)", true, ctx);
    const ev = fireEvent.click(container.querySelector("a")!, { button: 0 });
    expect(openUrlTarget).toHaveBeenCalledWith("https://example.com/x", { opener: "operator-click" });
    expect(ev).toBe(false);
  });

  it("a different session's anchor is not routed", () => {
    const ctx = makeToolContext({ sessionId: "other" });
    const { container } = renderIn("[out](https://example.com/x)", true, ctx);
    const ev = fireEvent.click(container.querySelector("a")!, { button: 0 });
    expect(openUrlTarget).not.toHaveBeenCalled();
    expect(ev).toBe(true);
  });
});

describe("MarkdownContent — relative anchors open as file links (#E9–#E11)", () => {
  type FileLinkProps = Parameters<NonNullable<ToolContext["fileLink"]>>[0];
  const fileLink = vi.fn<(p: FileLinkProps) => React.ReactNode>();
  const ctxWith = (cwd: string | undefined): ToolContext => ({
    cwd,
    sessionId: "s1",
    fileLink: (p) => {
      fileLink(p);
      return <button type="button" data-testid="file-link">{p.children}</button>;
    },
  });
  afterEach(() => fileLink.mockReset());

  function renderRel(href: string, opts: { cwd?: string; base?: { cwd: string; dir: string } } = {}) {
    const ctx = opts.cwd === undefined ? undefined : ctxWith(opts.cwd);
    return render(
      <ThemeProvider>
        <MarkdownContent content={`[link text](${href})`} context={ctx} imageBase={opts.base} />
      </ThemeProvider>,
    );
  }

  const MENTIONS: Array<[string, { path: string; line?: number; absolute?: boolean }]> = [
    ["docs/guide.md", { path: "docs/guide.md" }],
    ["./a/b.md", { path: "a/b.md" }],
    ["src/a.ts#L12", { path: "src/a.ts", line: 12 }],
    ["docs/guide.md#setup", { path: "docs/guide.md" }],
    ["a%20b.md?x=1", { path: "a b.md" }],
  ];
  for (const [href, want] of MENTIONS) {
    it(`${href} → fileLink ${want.path}${want.line ? `:${want.line}` : ""}`, () => {
      renderRel(href, { cwd: "/w/r" });
      expect(fileLink).toHaveBeenCalledTimes(1);
      const call = fileLink.mock.calls[0][0];
      expect(call.path).toBe(want.path);
      expect(call.line).toBe(want.line);
      expect(call.absolute ?? false).toBe(want.absolute ?? false);
      expect(screen.getByTestId("file-link").textContent).toBe("link text"); // authored text kept
      expect(document.querySelector("a")).toBeNull();
    });
  }

  for (const href of ["/settings/access", "//evil.com/x", "#section", "mailto:a@b.c", "ftp://x/y"]) {
    it(`${href} renders the pre-change anchor and never calls fileLink`, () => {
      const { container } = renderRel(href, { cwd: "/w/r" });
      expect(fileLink).not.toHaveBeenCalled();
      const a = container.querySelector("a");
      if (href === "ftp://x/y") {
        // the markdown protocol allow-list drops it; either way it is not a file link
        expect(container.querySelector("button")).toBeNull();
      } else {
        expect(a?.getAttribute("href")).toBe(href);
      }
    });
  }

  it("#E10 base is the previewed document's directory (inside cwd → cwd-relative)", () => {
    renderRel("../b/next.md", { cwd: "/w/r", base: { cwd: "/w/r", dir: "docs/a" } });
    expect(fileLink.mock.calls[0][0].path).toBe("docs/b/next.md");
    expect(fileLink.mock.calls[0][0].absolute ?? false).toBe(false);
  });

  it("#E10 an absolute document directory inside cwd is expressed cwd-relative", () => {
    renderRel("next.md", { cwd: "/w/r", base: { cwd: "/w/r", dir: "/w/r/docs/a" } });
    expect(fileLink.mock.calls[0][0].path).toBe("docs/a/next.md");
  });

  it("#E10 a document outside cwd resolves to an absolute path", () => {
    renderRel("x.md", { cwd: "/w/r", base: { cwd: "/w/r", dir: "/home/u/notes" } });
    expect(fileLink.mock.calls[0][0].path).toBe("/home/u/notes/x.md");
    expect(fileLink.mock.calls[0][0].absolute).toBe(true);
  });

  it("a relative link that climbs out of cwd becomes absolute", () => {
    renderRel("../../x.md", { cwd: "/w/r" });
    expect(fileLink.mock.calls[0][0].path).toBe("/x.md");
    expect(fileLink.mock.calls[0][0].absolute).toBe(true);
  });

  it("#E11 no base (no ToolContext cwd, no ImageBase) → identical to pre-change", () => {
    const { container } = renderRel("docs/x.md");
    expect(fileLink).not.toHaveBeenCalled();
    expect(container.querySelector("a")?.getAttribute("href")).toBe("docs/x.md");
  });

  it("a ToolContext without fileLink keeps the anchor (linkification gate)", () => {
    const { container } = render(
      <ThemeProvider>
        <MarkdownContent content="[t](docs/x.md)" context={{ cwd: "/w/r" }} />
      </ThemeProvider>,
    );
    expect(container.querySelector("a")?.getAttribute("href")).toBe("docs/x.md");
  });

  it("an undecodable percent sequence keeps the anchor", () => {
    const { container } = renderRel("a%ZZ.md", { cwd: "/w/r" });
    expect(fileLink).not.toHaveBeenCalled();
    expect(container.querySelector("a")).not.toBeNull();
  });
});
