import React from "react";
import ReactMarkdown from "react-markdown";
import { SafeLink } from "../../lib/nav/safe-navigation.js";

interface Props {
  content: string;
  /**
   * Keep paragraphs and lists when the content spans several lines, so a
   * multi-line ask_user title is not flattened into one run-on line.
   * Single-line content stays inline either way.
   */
  block?: boolean;
}

const INLINE_ELEMENTS = ["strong", "em", "code", "a"];
const BLOCK_ELEMENTS = [...INLINE_ELEMENTS, "p", "ul", "ol", "li", "br"];

/**
 * Renders markdown restricted to inline elements only (strong, em, code, a).
 * Block elements like <p>, <ul>, <h1> are unwrapped to their text content,
 * keeping the output suitable for single-line compact layouts.
 * With `block`, multi-line content also keeps <p>/<ul>/<ol>/<li>.
 */
export function InlineMarkdown({ content, block = false }: Props) {
  const multiline = block && content.includes("\n");
  return (
    <ReactMarkdown
      allowedElements={multiline ? BLOCK_ELEMENTS : INLINE_ELEMENTS}
      unwrapDisallowed={true}
      components={{
        p({ children }) {
          return <p className="my-1 first:mt-0 last:mb-0">{children}</p>;
        },
        ul({ children }) {
          return <ul className="list-disc ml-5 my-1">{children}</ul>;
        },
        ol({ children }) {
          return <ol className="list-decimal ml-5 my-1">{children}</ol>;
        },
        code({ children, ...props }) {
          return (
            <code
              className="bg-[var(--bg-surface)] px-1 py-0.5 rounded text-[length:inherit] font-mono"
              {...props}
            >
              {children}
            </code>
          );
        },
        a({ children, href, ...props }) {
          return (
            <SafeLink
              href={href}
              className="text-blue-400 hover:underline"
              target="_blank"
              rel="noopener noreferrer"
              {...props}
            >
              {children}
            </SafeLink>
          );
        },
      }}
    >
      {content}
    </ReactMarkdown>
  );
}
