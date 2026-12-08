/**
 * Context breakdown details: four tables (Tools, Context files, Skills, System
 * prompt blocks) + footer. Two shells share `DetailsContent`:
 *  - desktop drawer: non-modal `role="complementary"`, 420 px, no focus trap;
 *    Escape (focus inside) / Close return focus to the ring;
 *  - mobile sheet: full-screen modal `role="dialog"` with a Back button.
 * Untrusted names (tools, skills, paths) render as React text only.
 *
 * See change: add-context-breakdown-view (D9).
 */
import { LayerPortal } from "@blackbelt-technology/pi-dashboard-client-utils/LayerPortal";
import type { ContextBreakdownMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { approxTokens, deriveRows, type ItemRow, type Section } from "../../lib/context-breakdown-rows.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { CategoryBar, CategoryRows, pctText, UsageLine } from "./ContextBreakdownPopover.js";
import type { ContextUsageValue } from "./ring-math.js";

const TOP = 10;
const PATH_MAX = 30;
const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]";

/** Selector of the ring trigger (desktop button / mobile button) focus returns to. */
export const RING_TRIGGER_SELECTOR = "[data-context-ring-trigger]";
export const focusRingTrigger = (): void => document.querySelector<HTMLElement>(RING_TRIGGER_SELECTOR)?.focus();

/** `~/Project/pi-agent-dashboard/AGENTS.md` → `~/Project/pi-agent…/AGENTS.md` (tail kept) when longer than `max`. */
export function middleTruncate(path: string, max: number): string {
  if (path.length <= max) return path;
  const slash = path.lastIndexOf("/");
  const tail = slash >= 0 ? path.slice(slash) : path.slice(-8);
  const head = path.slice(0, Math.max(6, max - tail.length - 1));
  return `${head}…${tail}`;
}

/** Local `HH:MM`. */
export function formatMeasuredAt(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

type SectionId = "tools" | "files" | "skills" | "blocks";

function DetailsSection({ id, title, noun, section, showSource, isPath }: { id: SectionId; title: string; noun: string; section: Section; showSource?: boolean; isPath?: boolean }) {
  const [all, setAll] = useState(false);
  const shown: ItemRow[] = all ? section.rows : section.rows.slice(0, TOP);
  const headId = `context-h-${id}`;
  const nameHead = isPath ? i18nT("contextBreakdown.col.path", undefined, "Path") : id === "blocks" ? i18nT("contextBreakdown.col.block", undefined, "Block") : i18nT("contextBreakdown.col.name", undefined, "Name");
  return (
    <section aria-labelledby={headId} data-testid={`context-section-${id}`}>
      <h4 id={headId} className="m-0 mb-1 flex items-baseline gap-2 text-xs font-semibold text-[var(--text-primary)]">
        {title}
        <span className="font-normal text-[var(--text-tertiary)]">{section.count} {noun}</span>
        <span className="ml-auto font-normal tabular-nums text-[var(--text-secondary)]">{i18nT("contextBreakdown.tokensTotal", { tokens: approxTokens(section.total) }, `${approxTokens(section.total)} tokens`)}</span>
      </h4>
      <table className="w-full table-fixed border-collapse text-left">
        <caption className="sr-only">{title}</caption>
        <thead>
          <tr className="text-[10px] uppercase tracking-wide text-[var(--text-tertiary)]">
            <th scope="col" className="py-1 pr-2 font-medium">{nameHead}</th>
            {showSource ? <th scope="col" className="w-[30%] py-1 pr-2 font-medium">{i18nT("contextBreakdown.col.source", undefined, "Source")}</th> : null}
            <th scope="col" className="w-16 py-1 text-right font-medium">{i18nT("contextBreakdown.col.tokens", undefined, "Tokens")}</th>
            <th scope="col" className="w-14 py-1 text-right font-medium">{i18nT("contextBreakdown.col.share", undefined, "Share")}</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r, i) => (
            <tr key={`${i}-${r.name}`} data-row="item" className="border-t border-[var(--border-primary)]">
              <td className="truncate py-1 pr-2" title={r.name} data-testid="context-name-cell">
                <span className="font-mono text-[var(--text-primary)]">{isPath ? middleTruncate(r.name, PATH_MAX) : r.name}</span>
              </td>
              {showSource ? <td className="truncate py-1 pr-2 text-[var(--text-secondary)]" title={r.source}>{r.source}</td> : null}
              <td className="py-1 text-right align-top tabular-nums text-[var(--text-secondary)]">{approxTokens(r.tokens)}</td>
              <td className="py-1 text-right align-top tabular-nums text-[var(--text-tertiary)]">{pctText(r.share)}</td>
            </tr>
          ))}
          {section.overhead !== undefined ? (
            <tr data-row="overhead" className="border-t border-[var(--border-primary)]">
              <td className="truncate py-1 pr-2 italic text-[var(--text-tertiary)]" title={i18nT("contextBreakdown.overheadTitle", undefined, "Category total minus the listed items")}>
                {i18nT("contextBreakdown.overhead", undefined, "Overhead")}
              </td>
              {showSource ? <td className="py-1 pr-2 text-[var(--text-tertiary)]">—</td> : null}
              <td className="py-1 text-right tabular-nums text-[var(--text-secondary)]">{approxTokens(section.overhead)}</td>
              <td className="py-1 text-right tabular-nums text-[var(--text-tertiary)]">{pctText(section.overheadShare ?? 0)}</td>
            </tr>
          ) : null}
        </tbody>
      </table>
      {section.rows.length > TOP ? (
        <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className={`mt-1 rounded px-1 text-xs text-[var(--accent-text)] hover:underline ${FOCUS}`}>
          {all ? i18nT("contextBreakdown.showTop", { n: TOP }, `Show top ${TOP}`) : i18nT("contextBreakdown.showAll", { n: section.rows.length }, `Show all (${section.rows.length})`)}
        </button>
      ) : null}
    </section>
  );
}

/** Body shared by the drawer and the sheet. */
export function DetailsContent({ breakdown, usage }: { breakdown: ContextBreakdownMessage; usage: ContextUsageValue }) {
  const rows = deriveRows(breakdown, usage);
  return (
    <div className="flex flex-col gap-4 text-xs" data-testid="context-details-content">
      <div className="flex flex-col gap-2.5">
        <UsageLine usage={usage} estimate />
        <CategoryBar rows={rows} />
        <CategoryRows rows={rows} />
      </div>
      <DetailsSection id="tools" title={i18nT("contextBreakdown.sec.tools", undefined, "Tools")} noun={i18nT("contextBreakdown.noun.tools", undefined, "tools")} section={rows.tools} showSource />
      <DetailsSection id="files" title={i18nT("contextBreakdown.sec.files", undefined, "Context files")} noun={i18nT("contextBreakdown.noun.files", undefined, "files")} section={rows.contextFiles} isPath />
      <DetailsSection id="skills" title={i18nT("contextBreakdown.sec.skills", undefined, "Skills")} noun={i18nT("contextBreakdown.noun.skills", undefined, "skills")} section={rows.skills} />
      <DetailsSection id="blocks" title={i18nT("contextBreakdown.sec.blocks", undefined, "System prompt blocks")} noun={i18nT("contextBreakdown.noun.blocks", undefined, "blocks")} section={rows.blocks} />
      <p className="m-0 border-t border-[var(--border-primary)] pt-2 text-[var(--text-tertiary)]" data-testid="context-details-footer">
        {i18nT("contextBreakdown.footer", { time: formatMeasuredAt(breakdown.measuredAt) }, `Estimated from the last measured request (${formatMeasuredAt(breakdown.measuredAt)}).`)}
      </p>
    </div>
  );
}

/** Modal sheet: keep Tab inside `root`. */
function trapTab(e: KeyboardEvent<HTMLElement>, root: HTMLElement): void {
  const f = [...root.querySelectorAll<HTMLElement>("button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")];
  if (f.length === 0) return;
  const edge = e.shiftKey ? f[0] : f[f.length - 1];
  if (document.activeElement !== edge) return;
  e.preventDefault();
  (e.shiftKey ? f[f.length - 1] : f[0]).focus();
}

export interface ContextBreakdownDrawerProps {
  breakdown: ContextBreakdownMessage;
  usage: ContextUsageValue;
  /** Close (button / Escape inside). Focus is moved to the ring first. */
  onClose: () => void;
  /** `sheet` = full-screen modal shell for phones (Back button). Default: desktop drawer. */
  variant?: "drawer" | "sheet";
}

export function ContextBreakdownDrawer({ breakdown, usage, onClose, variant = "drawer" }: ContextBreakdownDrawerProps) {
  const sheet = variant === "sheet";
  const closeRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
  }, []);
  const close = () => {
    focusRingTrigger();
    onClose();
  };
  const label = i18nT("contextBreakdown.drawerTitle", undefined, "Context breakdown");
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
      return;
    }
    if (sheet && e.key === "Tab" && rootRef.current) trapTab(e, rootRef.current);
  };
  const header = (
    <div className="flex items-center gap-2 border-b border-[var(--border-primary)] px-3 py-2">
      {sheet ? (
        <button ref={closeRef} type="button" onClick={close} className={`min-h-[44px] rounded px-2 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] ${FOCUS}`}>
          {i18nT("contextBreakdown.back", undefined, "Back")}
        </button>
      ) : null}
      <h3 className="m-0 flex-1 text-sm font-semibold text-[var(--text-primary)]">{label}</h3>
      {sheet ? null : (
        <button ref={closeRef} type="button" onClick={close} aria-label={i18nT("contextBreakdown.close", undefined, "Close")} className={`min-h-8 min-w-8 rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] ${FOCUS}`}>
          ×
        </button>
      )}
    </div>
  );
  const body = (
    <div className="min-h-0 flex-1 overflow-y-auto p-3">
      <DetailsContent breakdown={breakdown} usage={usage} />
    </div>
  );
  if (sheet) {
    return (
      <LayerPortal>
        <section
          ref={rootRef}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          data-testid="context-breakdown-sheet"
          onKeyDown={onKeyDown}
          className="fixed inset-0 z-dialog flex flex-col bg-[var(--bg-secondary)] text-[var(--text-primary)]"
        >
          {header}
          {body}
        </section>
      </LayerPortal>
    );
  }
  return (
    <aside
      ref={rootRef}
      role="complementary"
      aria-label={label}
      data-testid="context-breakdown-drawer"
      onKeyDown={onKeyDown}
      className="flex h-full w-[420px] max-w-[45%] shrink-0 flex-col border-l border-[var(--border-primary)] bg-[var(--bg-secondary)] text-[var(--text-primary)]"
    >
      {header}
      {body}
    </aside>
  );
}
