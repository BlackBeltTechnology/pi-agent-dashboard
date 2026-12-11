/**
 * Lightweight stand-in for `components/preview/MarkdownContent` and `components/interactive-renderers/InlineMarkdown`
 * in the welcome tutorial bundle ONLY.
 *
 * The real component pulls react-markdown + rehype-raw (parse5) + katex + react-syntax-highlighter (refractor,
 * ~935 KB) + dompurify + yaml: ~2.3 MB of a 4 MB single-file page, for question/notice text that is a few
 * sentences of inline markdown. The welcome vite config redirects the real module here (`swapModules` in
 * `packages/welcome/scripts/specimen-build.mjs`); the client build never loads this file.
 *
 * Renders the subset agents actually put in `ask_user` / notice text: paragraphs, `- ` / `* ` lists, `**bold**`,
 * `*italic*` / `_italic_`, `` `code` ``. No HTML, no links (rendered as their text), no images, no tables, no fences:
 * everything is React text nodes, so there is no injection surface.
 * See change: add-welcome-tutorial (task 0.2).
 */
import React, { type ReactNode } from "react";

interface Props {
  content: string;
  // Accepted for call-site compatibility with the real component; ignored.
  context?: unknown;
  frontmatter?: unknown;
  imageBase?: unknown;
  mermaidSource?: unknown;
  staticSource?: boolean;
}

const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|_[^_\n]+_|\[[^\]\n]+\]\([^)\n]*\))/g;

function inline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={i} className="rounded bg-[var(--bg-code)] px-1 py-px font-mono text-[0.92em]">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if ((part.startsWith("*") || part.startsWith("_")) && part.length > 2 && part.endsWith(part[0])) return <em key={i}>{part.slice(1, -1)}</em>;
    const link = /^\[([^\]]+)\]\([^)]*\)$/.exec(part);
    return link ? link[1] : part;
  });
}

const BULLET = /^\s*[-*]\s+/;

/** Inline-only variant (`InlineMarkdown`): one run of inline markup; `block` keeps line breaks. */
export function InlineMarkdown({ content, block = false }: { content: string; block?: boolean }) {
  const lines = block ? content.split("\n") : [content.replace(/\n+/g, " ")];
  return <>{lines.flatMap((l, j) => (j === 0 ? inline(l) : [<br key={`b${j}`} />, ...inline(l)]))}</>;
}

export const MarkdownContent = React.memo(function MarkdownContent({ content }: Props) {
  const blocks = content.split(/\n{2,}/).filter((b) => b.trim() !== "");
  return (
    <div className="markdown-content">
      {blocks.map((block, i) => {
        const lines = block.split("\n");
        if (lines.every((l) => BULLET.test(l))) {
          return (
            <ul key={i} className="list-disc pl-5">
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(BULLET, ""))}</li>
              ))}
            </ul>
          );
        }
        return <p key={i}>{lines.flatMap((l, j) => (j === 0 ? inline(l) : [<br key={`b${j}`} />, ...inline(l)]))}</p>;
      })}
    </div>
  );
});
