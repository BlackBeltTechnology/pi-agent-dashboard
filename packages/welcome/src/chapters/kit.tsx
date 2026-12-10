/**
 * Small presentational helpers shared by the chapters. Plain markup + the CSS in `styles.css`
 * (dashboard theme tokens only). No state, no bridge calls except `Action`.
 * See change: add-welcome-tutorial (tasks 3.4–3.8).
 */
import { Fragment, type ReactNode, useId } from "react";
import { useT } from "../i18n";
import { openDialog } from "../sdk";
import { type AnatomyAnchorId, type AnatomyLetter, partLetter } from "../tour-anchors";

/** Inline markup in catalog strings: `` `code` `` and `**bold**`. Everything else is plain text (never HTML). */
export function Rich({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (p.length > 2 && p.startsWith("`") && p.endsWith("`")) return <code key={i}>{p.slice(1, -1)}</code>;
        if (p.length > 4 && p.startsWith("**") && p.endsWith("**")) return <strong key={i}>{p.slice(2, -2)}</strong>;
        return <Fragment key={i}>{p}</Fragment>;
      })}
    </>
  );
}

/** A titled `<section>` (h2) of a chapter. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="chapter-section">
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

/** A side note. `warn` is for side effects outside the project (the global-write disclosure). */
export function Callout({ kind = "info", children }: { kind?: "info" | "warn"; children: ReactNode }) {
  return (
    <div role="note" className={`callout callout-${kind}`}>
      {children}
    </div>
  );
}

/** `<pre><code>` block for commands and config snippets (never translated). */
export function CodeBlock({ children }: { children: string }) {
  return (
    <pre className="codeblock">
      <code>{children}</code>
    </pre>
  );
}

/** A figure (shot or specimen) with an optional caption. */
export function Figure({ caption, children }: { caption?: string; children: ReactNode }) {
  return (
    <figure className="figure">
      {children}
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  );
}

/** A button that asks the dashboard to open a dialog / settings page (`openDialog` bridge verb). */
export function Action({ dialog, children }: { dialog: Parameters<typeof openDialog>[0]; children: ReactNode }) {
  return (
    <button type="button" className="action-button" onClick={() => openDialog(dialog)}>
      {children}
    </button>
  );
}

/**
 * Reference to an Anatomy part: its letter (from the ONE letter map, `tour-anchors.ts`) and its
 * translated name. Later chapters write `<PartRef id="E-directory-card" />`; never a bare letter.
 */
export function PartRef({ id }: { id: AnatomyAnchorId }) {
  const t = useT();
  const letter: AnatomyLetter = partLetter(id);
  return (
    <span className="part-ref">
      <b className="part-letter">{letter}</b> {t(`anatomy.part.${letter}.name`)}
    </span>
  );
}
