/** Filters, kept in the URL (spec "Filters in the URL"). */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiCheck, mdiChevronDown, mdiClose, mdiMagnify } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useState } from "react";
import { doneStates, FACETS, type Facet, type Filters, facetValues, type LoadedBoard, stateLabel } from "./board-logic.js";
import { StatusPill } from "./parts.js";
import { usePopover } from "./popover.js";

const CHIP = "focus-ring inline-flex min-h-[32px] max-sm:min-h-[44px] items-center gap-1 rounded-full border px-2.5 text-xs font-semibold";
const OFF = "bg-[var(--bg-tertiary)] border-[var(--border-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]";
const ON = "bg-[var(--severity-info-bg)] border-[var(--severity-info-border)] text-[var(--severity-info-fg)]";

export type EditQuery = (edit: (query: URLSearchParams) => void) => void;

const setValues = (query: URLSearchParams, facet: Facet, values: readonly string[]) => {
  query.delete(facet);
  for (const value of values) query.append(facet, value);
};

function useFacetLabel(): (facet: Facet) => string {
  const t = useT();
  return (facet) => {
    switch (facet) {
      case "status":
        return t("status", undefined, "Status");
      case "assignee":
        return t("assignee", undefined, "Assignee");
      case "component":
        return t("component", undefined, "Component");
      case "module":
        return t("module", undefined, "Module");
      case "type":
        return t("type", undefined, "Type");
      case "priority":
        return t("priorityField", undefined, "Priority");
      default:
        return t("label", undefined, "Label");
    }
  };
}

function FacetPicker({ facet, label, values, selected, onToggle, show }: { facet: Facet; label: string; values: string[]; selected: string[]; onToggle: (value: string) => void; show: (value: string) => ReactNode }) {
  const { open, setOpen, ref, onKeyDown } = usePopover();
  return (
    <div className="relative" ref={ref} onKeyDown={onKeyDown}>
      <button type="button" aria-expanded={open} data-testid={`ticket-facet-${facet}`} className={`${CHIP} ${selected.length > 0 ? ON : OFF}`} onClick={() => setOpen(!open)}>
        {label}
        {selected.length > 0 ? <span className="tabular-nums">· {selected.length}</span> : null}
        <Icon path={mdiChevronDown} size={0.5} aria-hidden="true" />
      </button>
      {open ? (
        <fieldset
          className="absolute left-0 z-popover mt-1 max-h-[320px] min-w-[220px] max-w-[320px] overflow-y-auto rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1 shadow-lg"
          data-testid={`ticket-facet-menu-${facet}`}
        >
          <legend className="sr-only">{label}</legend>
          {values.map((value) => (
            <label key={value} data-testid={`ticket-facet-option-${facet}-${value}`} className="flex min-h-[36px] max-sm:min-h-[44px] cursor-pointer items-center gap-2 rounded-md px-2 text-sm text-[var(--text-primary)] hover:bg-[var(--bg-hover)]">
              <input type="checkbox" checked={selected.includes(value)} onChange={() => onToggle(value)} className="focus-ring" />
              {show(value)}
            </label>
          ))}
        </fieldset>
      ) : null}
    </div>
  );
}

export function FilterBar({ board, filters, shown, edit, renamed }: { board: LoadedBoard; filters: Filters; shown: number; edit: EditQuery; renamed: readonly { from: string; to: string }[] }) {
  const t = useT();
  const facetLabel = useFacetLabel();
  const { workflow } = board;
  const [text, setText] = useState({ typed: filters.text, seen: filters.text });
  // The URL is the state; what is typed only stays ahead of it until the next render.
  if (text.seen !== filters.text) setText({ typed: filters.text, seen: filters.text });

  const behindClosed = doneStates(workflow).slice(1);
  // Every state may be chosen, an empty one too; the other facets list what the cards have.
  const valuesOf = (facet: Facet): string[] => {
    const present = facet === "status" ? workflow.states : [...new Set(board.cards.flatMap((card) => facetValues(board, card, facet)))].sort((a, b) => a.localeCompare(b));
    return [...new Set([...present, ...filters.facets[facet]])];
  };
  const toggle = (facet: Facet, value: string) =>
    edit((query) => {
      const values = filters.facets[facet];
      setValues(query, facet, values.includes(value) ? values.filter((v) => v !== value) : [...values, value]);
    });
  const toggleClosed = () =>
    edit((query) => {
      if (!filters.closed) return query.set("closed", "1");
      query.delete("closed");
      setValues(query, "status", filters.facets.status.filter((state) => !behindClosed.includes(state)));
    });
  const showStatus = (state: string) =>
    workflow.states.includes(state) ? (
      <span className="flex min-w-0 items-center gap-1.5">
        <StatusPill workflow={workflow} state={state} />
        {stateLabel(workflow, state) === state ? null : <span className="whitespace-nowrap font-mono text-[11px] text-[var(--text-secondary)]">{state}</span>}
      </span>
    ) : (
      <span className="truncate">{state}</span>
    );
  const active = FACETS.flatMap((facet) => filters.facets[facet].map((value) => ({ facet, value })));

  return (
    <div className="flex flex-col gap-2 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-2" data-testid="ticket-filterbar">
      <div className="flex flex-wrap items-center gap-1.5">
        <label className="relative flex items-center max-sm:w-full">
          <span className="sr-only">{t("filterText", undefined, "Filter by key or title")}</span>
          <Icon path={mdiMagnify} size={0.6} className="pointer-events-none absolute left-2 text-[var(--text-secondary)]" aria-hidden="true" />
          <input
            type="search"
            value={text.typed}
            onChange={({ target: { value } }) => {
              setText({ typed: value, seen: value });
              edit((query) => (value ? query.set("q", value) : query.delete("q")));
            }}
            placeholder={t("filterText", undefined, "Filter by key or title")}
            data-testid="ticket-filter-text"
            className="focus-ring min-h-[32px] max-sm:min-h-[44px] w-[230px] max-sm:w-full rounded border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] pl-7 pr-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
          />
        </label>
        {FACETS.map((facet) => (
          <FacetPicker
            key={facet}
            facet={facet}
            label={facetLabel(facet)}
            values={valuesOf(facet)}
            selected={filters.facets[facet]}
            onToggle={(value) => toggle(facet, value)}
            show={facet === "status" ? showStatus : (value) => <span className="truncate">{value}</span>}
          />
        ))}
        <span className="mx-1 h-[18px] w-px bg-[var(--border-secondary)]" aria-hidden="true" />
        <button type="button" aria-pressed={filters.closed} data-testid="ticket-show-closed" className={`${CHIP} ${filters.closed ? ON : OFF}`} onClick={toggleClosed}>
          {filters.closed ? <Icon path={mdiCheck} size={0.5} aria-hidden="true" /> : null}
          {t("showClosed", undefined, "Show closed")}
        </button>
        <span className="ml-auto text-[12px] tabular-nums text-[var(--text-secondary)]" role="status" data-testid="ticket-shown-count">
          {t("shownCount", { count: shown }, "Tickets: {count}")}
        </span>
      </div>
      {renamed.length > 0 ? (
        <p role="status" className="m-0 text-[12px] text-[var(--text-secondary)]" data-testid="ticket-renamed-notice">
          {renamed.map(({ from, to }) => t("renamed", { from, to }, "{from} is now {to}")).join(" · ")}
        </p>
      ) : null}
      {filters.text || active.length > 0 ? (
        <ul aria-label={t("activeFilters", undefined, "Active filters")} className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0" data-testid="ticket-active-filters">
          {filters.text ? (
            <li>
              <button type="button" className={`${CHIP} ${ON}`} aria-label={t("removeFilter", { filter: filters.text }, "Remove filter {filter}")} onClick={() => edit((query) => query.delete("q"))}>
                “{filters.text}” <Icon path={mdiClose} size={0.5} aria-hidden="true" />
              </button>
            </li>
          ) : null}
          {active.map(({ facet, value }) => {
            const filter = `${facetLabel(facet)}: ${facet === "status" ? stateLabel(workflow, value) : value}`;
            return (
              <li key={`${facet}=${value}`}>
                <button type="button" className={`${CHIP} ${ON}`} aria-label={t("removeFilter", { filter }, "Remove filter {filter}")} data-testid={`ticket-active-${facet}-${value}`} onClick={() => toggle(facet, value)}>
                  {filter} <Icon path={mdiClose} size={0.5} aria-hidden="true" />
                </button>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              className="focus-ring min-h-[32px] max-sm:min-h-[44px] px-2 text-[12px] font-semibold text-[var(--text-primary)] underline"
              onClick={() =>
                edit((query) => {
                  for (const name of ["q", ...FACETS]) query.delete(name);
                })
              }
            >
              {t("clearFilters", undefined, "Clear filters")}
            </button>
          </li>
        </ul>
      ) : null}
    </div>
  );
}
