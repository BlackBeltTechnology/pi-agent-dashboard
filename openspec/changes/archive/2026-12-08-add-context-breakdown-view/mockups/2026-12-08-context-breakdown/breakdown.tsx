// PROPOSED components for the context breakdown (mock-only; the app gets the real ones in the change):
//   BreakdownRing    - the header ring as a <button> + non-modal popover (S1, S3)
//   PopoverBody      - usage line, 8px stacked bar, category rows, Details (S1.2-S1.4, states)
//   DetailsContent   - the four tables + footer shared by dialog / drawer / sheet (S2)
// Tokens only (no raw colours). Category colour is always paired with a text label.
// The shipped popover pattern is `LayerPortal` + `fixed z-popover`; inside a mock pane (same document as the
// other panes) a fixed overlay would cover the whole site, so the popover is drawn `absolute` under its ring.
// See change: add-context-breakdown-view (ui-plan S1-S3).
import { ContextRing, ringTier } from "@app/components/session/ContextRing.tsx";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type Breakdown, type CatKey, type Row, usageOf } from "./data.ts";

// ---- formatting (mirrors ContextRing's private formatTokens) ----
export function fmt(n: number): string {
  if (n >= 1_000_000) {
    const m = (n / 1_000_000).toFixed(2);
    return `${m.endsWith("0") ? m.slice(0, -1) : m}M`;
  }
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}
/** Every token figure is an estimate: `≈` prefix + the ring's own formatting. An exact zero stays `0`. */
export const approx = (n: number) => (n === 0 ? "0" : `≈${fmt(n)}`);
const DASH = "—";
const pctOf = (f: number) => (f === 0 ? "0%" : f < 0.0005 ? "<0.1%" : `${(f * 100).toFixed(1)}%`);
/** `cost` adds the ` · $0.99` suffix the shipped `ContextRingButton` popover shows (phone popover). */
export const usageLine = (b: Breakdown, cost?: boolean) => {
  const pct = Math.min(100, Math.round((b.usedTokens / b.windowTokens) * 100));
  return `${pct}% · ${fmt(b.usedTokens)} of ${fmt(b.windowTokens)} tokens${cost && b.cost > 0 ? ` · $${b.cost.toFixed(2)}` : ""}`;
};

// ---- categories ----
const CATS: { key: CatKey; label: string; color: string }[] = [
  { key: "system", label: "System prompt", color: "var(--text-secondary)" },
  { key: "tools", label: "Tools", color: "var(--accent-blue-text)" },
  { key: "project", label: "Project context", color: "var(--accent-green-text)" },
  { key: "skills", label: "Skills catalogue", color: "var(--accent-orange-text)" },
  { key: "messages", label: "Messages", color: "var(--accent-purple-text)" },
];
const FREE_COLOR = "var(--border-secondary)";

const hint = (b: Breakdown, k: CatKey) =>
  k === "tools" ? `${b.counts.tools} tools` : k === "project" ? `${b.counts.files} files` : k === "skills" ? `${b.counts.skills} skills` : "";

/** Popover share = share of the context WINDOW (Free makes the rows sum to 100%). Over the window the bar is
 *  drawn full: segment widths are scaled by max(window, used), Free is 0 and the row shares keep the window basis. */
function shares(b: Breakdown) {
  const free = Math.max(0, b.windowTokens - b.usedTokens);
  const bar = Math.max(b.windowTokens, b.usedTokens);
  return { free, of: (n: number) => n / b.windowTokens, onBar: (n: number) => n / bar };
}

function Bar({ b }: { b: Breakdown }) {
  const { of, onBar } = shares(b);
  const label = `Context by category: ${CATS.map((c) => `${c.label} ${pctOf(of(b.cats[c.key]))}`).join(", ")}`;
  return (
    <div role="img" aria-label={label} data-testid="context-breakdown-bar" className="flex h-2 w-full gap-px overflow-hidden rounded-full bg-[var(--border-secondary)]">
      {CATS.map((c) => (
        <span key={c.key} style={{ width: `${onBar(b.cats[c.key]) * 100}%`, minWidth: 2, background: c.color }} />
      ))}
    </div>
  );
}

function Swatch({ color }: { color: string }) {
  return <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-sm" style={{ background: color }} />;
}

function CategoryRows({ b }: { b: Breakdown }) {
  const { free, of } = shares(b);
  const rows = [
    ...CATS.map((c) => ({ ...c, hint: hint(b, c.key), tokens: b.cats[c.key] })),
    { key: "free", label: "Free", color: FREE_COLOR, hint: "", tokens: free },
  ];
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0" data-testid="context-breakdown-rows">
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[8px_minmax(0,1fr)_auto_3.5rem] items-center gap-x-2">
          <Swatch color={r.color} />
          <span className="min-w-0 truncate text-[var(--text-primary)]">
            {r.label}
            {r.hint ? <span className="ml-1 text-[var(--text-tertiary)]">{r.hint}</span> : null}
          </span>
          <span className="tabular-nums text-[var(--text-secondary)]">{approx(r.tokens)}</span>
          <span className="text-right tabular-nums text-[var(--text-tertiary)]">{pctOf(of(r.tokens))}</span>
        </li>
      ))}
    </ul>
  );
}

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]";
const BTN = `inline-flex w-full items-center justify-center rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`;

export type PanelState = "present" | "pending";

export function UsageLine({ b, estimate, cost }: { b: Breakdown; estimate: boolean; cost?: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2" data-testid="context-breakdown-usage">
      <span className="tabular-nums text-[var(--text-primary)]">{usageLine(b, cost)}</span>
      {estimate ? (
        <span className="text-[var(--text-tertiary)]" title="Categories are estimated from the last request">
          ≈ estimate
        </span>
      ) : null}
    </div>
  );
}

/** Popover content. `touch` = 44px Details target (phone). */
export function PopoverBody({
  b, state = "present", touch, onDetails, detailsWrap,
}: { b: Breakdown; state?: PanelState; touch?: boolean; onDetails?: () => void; detailsWrap?: (el: ReactNode) => ReactNode }) {
  const details = (
    <button type="button" disabled={state !== "present"} onClick={onDetails} data-testid="context-breakdown-details" className={`${BTN} ${touch ? "min-h-[44px]" : "min-h-8"}`}>
      Details
    </button>
  );
  return (
    <div className="flex flex-col gap-2.5">
      <UsageLine b={b} estimate={state === "present"} cost={touch} />
      {state === "present" ? (
        <>
          <Bar b={b} />
          <CategoryRows b={b} />
        </>
      ) : (
        <p className="m-0 text-[var(--text-secondary)]" data-testid="context-breakdown-pending">
          Breakdown appears after the next model request.
        </p>
      )}
      {detailsWrap ? detailsWrap(details) : details}
    </div>
  );
}

export const PANEL = "w-full rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 text-xs text-[var(--text-primary)] shadow-lg";

/** 20px / 16px arc copy (ContextRing's `Arc` is not exported): same track, same tier stroke. */
function Arc({ pct, size }: { pct: number; size: number }) {
  const r = 6;
  const c = 2 * Math.PI * r;
  const stroke = { neutral: "var(--text-secondary)", blue: "var(--accent-blue-text)", green: "var(--accent-green-text)", orange: "var(--accent-orange-text)", red: "var(--accent-red-text)" }[ringTier(pct)];
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" style={{ transform: "rotate(-90deg)" }}>
      <circle cx="8" cy="8" r={r} fill="none" strokeWidth="2.5" stroke="var(--border-secondary)" />
      <circle cx="8" cy="8" r={r} fill="none" strokeWidth="2.5" strokeLinecap="round" stroke={stroke} strokeDasharray={`${((pct / 100) * c).toFixed(1)} ${c.toFixed(1)}`} />
    </svg>
  );
}

export interface BreakdownRingProps {
  b: Breakdown;
  state?: PanelState;
  /** `desktop`: real ContextRing inside a button, popover left-anchored. `touch`: 44px arc button, popover right-anchored. */
  variant?: "desktop" | "touch";
  defaultOpen?: boolean;
  onDetails?: () => void;
  /** Ring markers (Issue/Fix) around the trigger / the popover panel. */
  wrapButton?: (el: ReactNode) => ReactNode;
  wrapPanel?: (el: ReactNode) => ReactNode;
  detailsWrap?: (el: ReactNode) => ReactNode;
}

/** The proposed header ring: a button that opens the breakdown popover (non-modal dialog). */
export function BreakdownRing({ b, state = "present", variant = "desktop", defaultOpen = false, onDetails, wrapButton, wrapPanel, detailsWrap }: BreakdownRingProps) {
  const [open, setOpen] = useState(defaultOpen);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const touch = variant === "touch";
  const pct = Math.min(100, Math.round((b.usedTokens / b.windowTokens) * 100));

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const t = e.target as Node;
      if (panel.current?.contains(t) || btn.current?.contains(t)) return;
      setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
      btn.current?.focus();
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("touchstart", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("touchstart", outside);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const trigger = (
    <button
      ref={btn}
      type="button"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={`Context ${pct}% used, ${fmt(b.usedTokens)} of ${fmt(b.windowTokens)} tokens — show breakdown`}
      data-testid="context-breakdown-trigger"
      onClick={() => setOpen((v) => !v)}
      className={`inline-flex items-center justify-center rounded-lg hover:bg-[var(--bg-hover)] ${FOCUS} ${touch ? "min-h-[44px] min-w-[44px]" : ""}`}
    >
      {touch ? (
        <Arc pct={pct} size={20} />
      ) : (
        // The shipped ring face. aria-hidden + inert: the button is the only tab stop, name and tooltip owner.
        <span ref={(el) => { el?.setAttribute("inert", ""); }} aria-hidden="true" className="pointer-events-none inline-flex">
          <ContextRing usage={usageOf(b)} />
        </span>
      )}
    </button>
  );
  const body = (
    <div
      ref={panel}
      role="dialog"
      aria-modal="false"
      aria-label="Context usage"
      data-testid="context-breakdown-popover"
      className={PANEL}
    >
      <PopoverBody b={b} state={state} touch={touch} onDetails={onDetails} detailsWrap={detailsWrap} />
    </div>
  );
  return (
    <div className="relative inline-flex shrink-0">
      {wrapButton ? wrapButton(trigger) : trigger}
      {open ? (
        <div className={`absolute top-full z-popover ${wrapPanel ? "mt-3" : "mt-1"} w-80 max-w-[calc(100vw-1rem)] ${touch ? "right-0" : "left-0"}`}>{wrapPanel ? wrapPanel(body) : body}</div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Details (S2): four sections, top 10 + Show all (N), footer note
// ---------------------------------------------------------------------------------------------

const TOP = 10;

/** `~/Project/pi-agent-dashboard/AGENTS.md` -> `~/Project/pi-ag…/AGENTS.md` when longer than `max` (tail kept). */
function middleTruncate(path: string, max: number) {
  if (path.length <= max) return path;
  const tail = path.slice(path.lastIndexOf("/"));
  const head = path.slice(0, Math.max(6, max - tail.length - 1));
  return `${head}…${tail}`;
}

function Section({ title, rows, total, count, cols, noun, maxPath, otherLast, overhead, stack }: {
  title: string; rows: Row[]; total: number; count: number; cols: ("source" | "share")[]; noun: string; maxPath?: number; otherLast?: boolean;
  /** Add an `Overhead` row = category total minus the listed items. */
  overhead?: boolean;
  /** Narrow panels: the source sits under the name instead of in its own column. */
  stack?: boolean;
}) {
  const [all, setAll] = useState(false);
  const sorted = otherLast ? [...rows.filter((r) => r.name !== "other"), ...rows.filter((r) => r.name === "other")] : rows;
  const shown = all ? sorted : sorted.slice(0, TOP);
  const slug = title.toLowerCase().replace(/[^a-z]+/g, "-");
  const over = total - rows.reduce((a, r) => a + r.tokens, 0);
  const showSource = cols.includes("source") && !stack;
  const showShare = cols.includes("share");
  return (
    <section aria-labelledby={`h-${slug}`} data-testid={`context-section-${slug}`}>
      <h4 id={`h-${slug}`} className="m-0 mb-1 flex items-baseline gap-2 text-xs font-semibold text-[var(--text-primary)]">
        {title}
        <span className="font-normal text-[var(--text-tertiary)]">{count} {noun}</span>
        <span className="ml-auto font-normal tabular-nums text-[var(--text-secondary)]">{approx(total)} tokens</span>
      </h4>
      <table className="w-full table-fixed border-collapse text-left">
        <caption className="sr-only">{title} by tokens</caption>
        <thead>
          <tr className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)]">
            <th scope="col" className="py-1 pr-2 font-medium">{noun === "files" ? "Path" : noun === "blocks" ? "Block" : "Name"}</th>
            {showSource ? <th scope="col" className="w-[46%] py-1 pr-2 font-medium">Source</th> : null}
            <th scope="col" className="w-16 py-1 text-right font-medium">Tokens</th>
            {showShare ? <th scope="col" className="w-14 py-1 text-right font-medium">Share</th> : null}
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.name} className="border-t border-[var(--border-primary)]">
              <td className="truncate py-1 pr-2" title={r.source ? `${r.name} · ${r.source}` : r.name}>
                <span className="font-mono text-[var(--text-primary)]">{maxPath ? middleTruncate(r.name, maxPath) : r.name}</span>
                {stack && r.source ? <span className="block truncate text-[10px] text-[var(--text-tertiary)]">{r.source}</span> : null}
              </td>
              {showSource ? <td className="truncate py-1 pr-2 text-[var(--text-secondary)]" title={r.source}>{r.source}</td> : null}
              <td className="py-1 text-right align-top tabular-nums text-[var(--text-secondary)]">{approx(r.tokens)}</td>
              {showShare ? <td className="py-1 text-right align-top tabular-nums text-[var(--text-tertiary)]">{pctOf(r.tokens / total)}</td> : null}
            </tr>
          ))}
          {overhead ? (
            <tr className="border-t border-[var(--border-primary)]" data-testid={`context-overhead-${slug}`}>
              <td className="truncate py-1 pr-2 italic text-[var(--text-tertiary)]" title="Category total minus the listed items">Overhead</td>
              {showSource ? <td className="py-1 pr-2 text-[var(--text-tertiary)]">{DASH}</td> : null}
              <td className="py-1 text-right tabular-nums text-[var(--text-secondary)]">{approx(over)}</td>
              {showShare ? <td className="py-1 text-right tabular-nums text-[var(--text-tertiary)]">{pctOf(over / total)}</td> : null}
            </tr>
          ) : null}
        </tbody>
      </table>
      {rows.length > TOP ? (
        <button type="button" onClick={() => setAll((v) => !v)} data-testid={`context-showall-${slug}`} className={`mt-1 rounded px-1 text-xs text-[var(--accent-text)] hover:underline ${FOCUS}`}>
          {all ? `Show top ${TOP}` : `Show all (${count})`}
        </button>
      ) : null}
    </section>
  );
}

/** Body of the Details dialog / drawer / sheet. `narrow` drops the Source column's room and shortens paths. */
export function DetailsContent({ b, narrow }: { b: Breakdown; narrow?: boolean }) {
  return (
    <div className="flex flex-col gap-4 text-xs" data-testid="context-details-content">
      <div className="flex flex-col gap-2.5">
        <UsageLine b={b} estimate />
        <Bar b={b} />
        <CategoryRows b={b} />
      </div>
      <Section title="Tools" rows={b.tools} total={b.cats.tools} count={b.counts.tools} cols={["source", "share"]} noun="tools" overhead stack={narrow} />
      <Section title="Context files" rows={b.files} total={b.cats.project} count={b.counts.files} cols={["share"]} noun="files" maxPath={narrow ? 30 : 56} overhead />
      <Section title="Skills" rows={b.skills} total={b.cats.skills} count={b.counts.skills} cols={["share"]} noun="skills" overhead />
      <Section title="System prompt blocks" rows={b.blocks} total={b.cats.system} count={b.blocks.length} cols={["share"]} noun="blocks" otherLast />
      <p className="m-0 border-t border-[var(--border-primary)] pt-2 text-[var(--text-tertiary)]" data-testid="context-details-footer">
        Estimated from the last measured request ({b.measuredAt}).
      </p>
    </div>
  );
}
