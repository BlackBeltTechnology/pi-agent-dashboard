/**
 * Prism from its single-file entry (change: mock-site-load-budget, test-plan #F8).
 * The `react-syntax-highlighter` barrel pulls ~495 prebundled chunks into every
 * mock-site document; the six highlighter users import `dist/esm/prism` instead.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const FILES = [
  "preview/MarkdownContent.tsx",
  "preview/FilePreviewOverlay.tsx",
  "diff/DiffPanel.tsx",
  "tool-renderers/ReadToolRenderer.tsx",
  "tool-renderers/WriteToolRenderer.tsx",
  "tool-renderers/CtxToolRenderer.tsx",
];

describe("SyntaxHighlighter import path", () => {
  it.each(FILES)("%s imports Prism from dist/esm/prism, never the barrel", (rel) => {
    const src = readFileSync(path.resolve(__dirname, "..", rel), "utf8");
    expect(src).toMatch(/import SyntaxHighlighter from "react-syntax-highlighter\/dist\/esm\/prism";/);
    expect(src).not.toMatch(/from\s*["']react-syntax-highlighter["']/);
  });
});
