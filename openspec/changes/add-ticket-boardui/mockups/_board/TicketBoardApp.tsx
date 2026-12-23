// PROPOSED ticket board app (mock-only implementation of specs/ticket-board-ui). Runs inside the
// REAL <EmbeddedApp> against fixture-backed GET routes, so the mocks exercise data flow, URL filter
// state, routing, virtualization and keyboard behaviour, not just a picture. Tokens only
// (ui-contract.md recipes). Implementation moves it to packages/ticket-boardui-plugin/src/client/.
// See change: add-ticket-boardui (design D1, D4, D5, D6, D9, D11, D13).
import { defineDashboardApp, useAppHost } from "@blackbelt-technology/pi-dashboard-app-kit/react";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import {
  mdiAccountOutline,
  mdiAlertOutline,
  mdiArrowUpBold,
  mdiCheck,
  mdiCheckCircleOutline,
  mdiChevronDoubleUp,
  mdiChevronDown,
  mdiChevronUp,
  mdiEqual,
  mdiCircleHalfFull,
  mdiCircleOutline,
  mdiClose,
  mdiCommentOutline,
  mdiConsoleLine,
  mdiContentCopy,
  mdiLinkVariant,
  mdiMagnify,
  mdiPuzzleOutline,
  mdiRefresh,
  mdiSourceBranch,
  mdiSyncOff,
  mdiTagOutline,
} from "@mdi/js";
import { Icon } from "@mdi/react";
import { copyText } from "@rt/secure-context.ts";
import { SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import { useUiPrimitive } from "@rt/ui-primitive-context.tsx";
import { useVirtualizer } from "@tanstack/react-virtual";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Link, useLocation, useRoute, useSearch } from "wouter";
import type { BoardResponse, Card, Category, HeaderResponse, PartialDetail, TicketResponse, Tone, Workflow } from "./data.ts";

const API = "/api/plugins/ticket-boardui";
const KEY_RE = /^[A-Z][A-Z0-9]*-[0-9]+$/;
const SAFE_STATE = /^[a-z][a-z0-9_-]*$/;
/** Card estimate for the virtualizer (measured after mount). */
const CARD_ESTIMATE = 112;

// ── Shared board state (the top bar's HeaderContext reads the read-error count) ──
type Store = { board: BoardResponse | null; reload: () => void };
const store: Store = { board: null, reload: () => {} };
const listeners = new Set<() => void>();
const setStore = (patch: Partial<Store>) => {
  Object.assign(store, patch);
  for (const l of listeners) l();
};
const useStore = () =>
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => store.board,
  );

function useFolderCwd(): string {
  return useAppHost().folder?.cwd ?? "";
}

async function getJson<T>(fetcher: (p: string) => Promise<Response>, path: string): Promise<{ status: number; body: T }> {
  const res = await fetcher(path);
  return { status: res.status, body: (await res.json()) as T };
}

// ── Filters in the URL (D9: no "Mine") ────────────────────────────────────────
const FACETS = [
  // PROPOSED 2026-12-08: status facet; options = workflow states in order, choosing narrows the columns.
  { id: "status", label: "Status", of: (c: Card) => [c.status] },
  { id: "assignee", label: "Assignee", of: (c: Card) => (c.assignee ? [c.assignee] : []) },
  { id: "component", label: "Component", of: (c: Card) => c.components },
  { id: "module", label: "Module", of: (c: Card) => c.referenced_modules },
  { id: "type", label: "Type", of: (c: Card) => [c.type] },
  { id: "priority", label: "Priority", of: (c: Card) => [c.priority] },
  { id: "label", label: "Label", of: (c: Card) => c.labels },
] as const;
type FacetId = (typeof FACETS)[number]["id"];

function parseFilters(search: string) {
  const q = new URLSearchParams(search);
  const facets = Object.fromEntries(FACETS.map((f) => [f.id, q.getAll(f.id)])) as Record<FacetId, string[]>;
  return { text: q.get("q") ?? "", closed: q.get("closed") === "1", facets };
}

function matches(c: Card, f: ReturnType<typeof parseFilters>): boolean {
  const t = f.text.trim().toLowerCase();
  if (t && !c.key.toLowerCase().includes(t) && !c.title.toLowerCase().includes(t)) return false;
  return FACETS.every((facet) => {
    const want = f.facets[facet.id];
    return want.length === 0 || facet.of(c).some((v) => want.includes(v));
  });
}

function compareCards(a: Card, b: Card): number {
  if (a.rank !== null && b.rank !== null && a.rank !== b.rank) return a.rank - b.rank;
  if (a.rank === null && b.rank !== null) return 1;
  if (a.rank !== null && b.rank === null) return -1;
  if (a.created !== b.created) return a.created < b.created ? -1 : 1;
  const [pa, na] = a.key.split("-");
  const [pb, nb] = b.key.split("-");
  return pa === pb ? Number(na) - Number(nb) : (pa ?? "") < (pb ?? "") ? -1 : 1;
}

function useSearchParamsNav() {
  const search = useSearch();
  const [location, navigate] = useLocation();
  const set = useCallback(
    (mutate: (q: URLSearchParams) => void) => {
      const q = new URLSearchParams(search);
      mutate(q);
      const s = q.toString();
      navigate(`${location}${s ? `?${s}` : ""}`, { replace: true });
    },
    [search, location, navigate],
  );
  return { search, set };
}

// ── Small parts (ui-contract recipes) ─────────────────────────────────────────
const CHIP = "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] bg-[var(--bg-secondary)] text-[var(--text-secondary)] border border-[var(--border-subtle)] whitespace-nowrap";
const FILTER_CHIP =
  "focus-ring inline-flex items-center gap-1 rounded-full border px-2.5 min-h-[32px] max-sm:min-h-[44px] text-xs font-semibold";
const FILTER_OFF = "bg-[var(--bg-tertiary)] border-[var(--border-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]";
const FILTER_ON = "bg-[var(--severity-info-bg)] border-[var(--severity-info-border)] text-[var(--severity-info-fg)]";
const SMALL_BTN =
  "focus-ring inline-flex min-h-[32px] max-sm:min-h-[44px] items-center gap-1 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]";

const CATEGORY_ICON: Record<Category, string> = { todo: mdiCircleOutline, "in-progress": mdiCircleHalfFull, done: mdiCheckCircleOutline };

// ── Colour by meaning (proposed 2026-12-08) ───────────────────────────────────
/** Which parts are coloured. A mock's Current pane passes `false`s to show the earlier grey look. */
export const BoardLook = createContext<{ priority: boolean; status: boolean; /** false = ignore a `partial` detail (today's too-large state). */ partial?: boolean; /** false = no Status facet (the 2026-12-03 bar). */ statusFilter?: boolean }>({ priority: true, status: true });
const CATEGORY_TONE: Record<Category, Tone> = { todo: "neutral", "in-progress": "info", done: "success" };
/** State tone = its category's tone, fixed in the board (decided 2026-12-23). No state name in code (D5). */
function stateTone(wf: Workflow, s: string): Tone {
  return CATEGORY_TONE[wf.categories[s] ?? "todo"];
}
/** Priority bands by position in config `priorities` (highest first): 4 equal bands, no priority name in code (D6). */
const BAND_TONE: Tone[] = ["error", "warning", "info", "neutral"];
const BAND_ICON = [mdiChevronDoubleUp, mdiChevronUp, mdiEqual, mdiChevronDown];
function priorityBand(priorities: string[] | undefined, p: string): number | null {
  const i = priorities ? priorities.indexOf(p) : -1;
  if (!priorities || i < 0) return null;
  return Math.min(BAND_TONE.length - 1, Math.floor((i * BAND_TONE.length) / priorities.length));
}
/** Severity triple per tone (ui-contract: `--severity-X-fg` only on its own `-bg`). */
const TONE_CHIP: Record<Tone, string> = {
  error: "bg-[var(--severity-error-bg)] border-[var(--severity-error-border)] text-[var(--severity-error-fg)]",
  warning: "bg-[var(--severity-warning-bg)] border-[var(--severity-warning-border)] text-[var(--severity-warning-fg)]",
  info: "bg-[var(--severity-info-bg)] border-[var(--severity-info-border)] text-[var(--severity-info-fg)]",
  success: "bg-[var(--severity-success-bg)] border-[var(--severity-success-border)] text-[var(--severity-success-fg)]",
  neutral: "bg-[var(--severity-neutral-bg)] border-[var(--severity-neutral-border)] text-[var(--severity-neutral-fg)]",
};

function PriorityChip({ priority }: { priority: string }) {
  const look = useContext(BoardLook);
  const board = useStore();
  const band = look.priority ? priorityBand(board?.priorities, priority) : null;
  if (band === null)
    return (
      <span className={CHIP}>
        <Icon path={mdiArrowUpBold} size={0.4} aria-hidden="true" />
        <span className="sr-only">priority </span>
        {priority}
      </span>
    );
  const tone = BAND_TONE[band] as Tone;
  return (
    <span data-testid="ticket-priority" data-tone={tone} className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${TONE_CHIP[tone]}`}>
      <Icon path={BAND_ICON[band] as string} size={0.45} aria-hidden="true" />
      <span className="sr-only">priority </span>
      {priority}
    </span>
  );
}

function stateLabel(wf: Workflow, s: string) {
  return wf.labels?.[s] ?? s;
}

function ChipList({ values, icon, max = 3, label }: { values: string[]; icon: string; max?: number; label: string }) {
  if (values.length === 0) return null;
  const shown = values.slice(0, max);
  const rest = values.length - shown.length;
  return (
    <ul aria-label={label} className="m-0 flex list-none flex-wrap items-center gap-1 p-0">
      {shown.map((v) => (
        <li key={v} className={CHIP}>
          <Icon path={icon} size={0.45} aria-hidden="true" />
          {v}
        </li>
      ))}
      {rest > 0 ? (
        <li className={CHIP} title={values.slice(max).join(", ")}>
          +{rest}
          <span className="sr-only"> more {label.toLowerCase()}</span>
        </li>
      ) : null}
    </ul>
  );
}

export function CopyCommand({ command, backward = false, testId }: { command: string; backward?: boolean; testId?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const parts = command.split(/(<[a-zA-Z]+>)/g);
  return (
    <li className="flex items-center gap-2 min-w-0" data-testid={testId}>
      <code className="min-w-0 flex-1 whitespace-pre-wrap break-words rounded bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] px-2 py-1 font-mono text-[12px] text-[var(--text-primary)]" title={command}>
        {backward ? <span className="text-[var(--text-secondary)]" aria-hidden="true">↩ </span> : null}
        {parts.map((p, i) =>
          /^<[a-zA-Z]+>$/.test(p) ? (
            <span key={i} className="italic text-[var(--text-secondary)]">
              {p}
            </span>
          ) : (
            <span key={i}>{p}</span>
          ),
        )}
      </code>
      <button
        type="button"
        className={`${SMALL_BTN} shrink-0`}
        aria-label={`Copy command: ${backward ? "↩ backward move, " : ""}${command}`}
        onClick={() =>
          copyText(command).then(
            (ok) => setState(ok ? "copied" : "failed"),
            () => setState("failed"),
          )
        }
      >
        <Icon path={state === "copied" ? mdiCheck : mdiContentCopy} size={0.55} aria-hidden="true" />
        <span aria-hidden="true">{state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy"}</span>
      </button>
      <span role="status" className="sr-only">
        {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : ""}
      </span>
    </li>
  );
}

export interface OfferedCommand {
  command: string;
  /** Move target; absent for claim / note / edit. */
  state?: string;
  /** `tix` treats it as a move to an earlier state (marked `↩`). */
  backward: boolean;
}

/** Free workflow (design D1, 2026-12-16): every other state is a target, backward ones by `stateRank` marked `↩`. */
export function commandsFor(card: Card, wf: Workflow): { claim?: OfferedCommand; moves: OfferedCommand[]; other: OfferedCommand[] } {
  const rank = (s: string) => wf.stateRank[s] ?? 0;
  const firstDone = wf.states.find((s) => wf.categories[s] === "done");
  const moves = wf.states
    .filter((to) => to !== card.status && SAFE_STATE.test(to))
    .map((to) => {
      const of = to === "duplicate" ? " --of <KEY>" : "";
      const reason = wf.categories[to] === "done" && to !== firstDone ? ' --reason "<reason>"' : "";
      return { state: to, command: `tix move ${card.key} ${to}${of}${reason}`, backward: rank(to) < rank(card.status) };
    });
  const claimBack = rank(card.status) > rank(wf.start);
  return {
    ...(card.assignee ? {} : { claim: { command: `tix claim ${card.key}${claimBack ? " --backward" : ""}`, backward: claimBack } }),
    moves,
    other: [
      { command: `tix note ${card.key} "<text>"`, backward: false },
      { command: `tix edit ${card.key}`, backward: false },
    ],
  };
}

/** Above this many targets the moves collapse to one line plus a chip per state. */
const MAX_MOVE_LINES = 4;

function StateChip({ cmd }: { cmd: OfferedCommand }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <li>
      <button
        type="button"
        data-testid={`ticket-move-${cmd.state}`}
        title={cmd.command}
        aria-label={`Copy command: ${cmd.backward ? "↩ backward move, " : ""}${cmd.command}`}
        onClick={() =>
          copyText(cmd.command).then(
            (ok) => setState(ok ? "copied" : "failed"),
            () => setState("failed"),
          )
        }
        className={`${SMALL_BTN} font-mono`}
      >
        {cmd.backward ? <span aria-hidden="true">↩</span> : null}
        <span>{cmd.state}</span>
        <Icon path={state === "copied" ? mdiCheck : mdiContentCopy} size={0.5} aria-hidden="true" />
      </button>
      <span role="status" className="sr-only">
        {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : ""}
      </span>
    </li>
  );
}

function CommandsBlock({ card, wf }: { card: Card; wf: Workflow }) {
  const { claim, moves, other } = commandsFor(card, wf);
  const chips = moves.length > MAX_MOVE_LINES;
  const hasBackward = claim?.backward || moves.some((m) => m.backward);
  const row = (c: OfferedCommand) => <CopyCommand key={c.command} command={c.command} backward={c.backward} />;
  return (
    <Section title="Commands" testId="ticket-commands">
      <p className="m-0 text-[12px] text-[var(--text-secondary)]">The board is read-only. Run these in a terminal in this folder; replace the parts in angle brackets.</p>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {claim ? row(claim) : null}
        {chips ? <CopyCommand command={`tix move ${card.key} <state>`} /> : moves.map(row)}
        {chips ? (
          <li>
            <p className="m-0 mb-1 text-[12px] text-[var(--text-secondary)]">Copy the move to:</p>
            <ul aria-label="Move targets" data-testid="ticket-move-chips" className="m-0 flex list-none flex-wrap gap-1.5 p-0">
              {moves.map((m) => (
                <StateChip key={m.state} cmd={m} />
              ))}
            </ul>
          </li>
        ) : null}
        {other.map(row)}
      </ul>
      {hasBackward ? <p className="m-0 text-[12px] text-[var(--text-secondary)]">↩ moves the ticket back to an earlier state.</p> : null}
    </Section>
  );
}

// ── Card ──────────────────────────────────────────────────────────────────────
function TicketCard({ card, search, open }: { card: Card; search: string; open: boolean }) {
  return (
    <Link
      href={`/${card.key}${search ? `?${search}` : ""}`}
      data-testid={`ticket-card-${card.key}`}
      aria-current={open ? "true" : undefined}
      className={`focus-ring block rounded-[10px] border px-2.5 py-2 text-left no-underline ${
        open ? "border-[var(--accent)] bg-[var(--accent-soft)]" : "border-[var(--border-subtle)] bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)]"
      }`}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="font-mono text-[11px] font-semibold text-[var(--text-secondary)]">{card.key}</span>
        <span className={CHIP}>{card.type}</span>
        <PriorityChip priority={card.priority} />
        <span className="ml-auto inline-flex items-center gap-0.5 text-[11px] text-[var(--text-secondary)]" title={`${card.commentCount} comments`}>
          <Icon path={mdiCommentOutline} size={0.5} aria-hidden="true" />
          {card.commentCount}
          <span className="sr-only"> comments</span>
        </span>
      </div>
      <div className="mt-1 line-clamp-2 text-[12px] font-semibold text-[var(--text-primary)]">{card.title}</div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--text-secondary)]">
        <span className="inline-flex items-center gap-0.5 min-w-0">
          <Icon path={mdiAccountOutline} size={0.5} aria-hidden="true" />
          <span className="truncate">{card.assignee || "Unassigned"}</span>
        </span>
        {card.parent ? (
          <span title={`Parent ${card.parent}`}>
            <span aria-hidden="true">↑ </span>
            <span className="sr-only">parent </span>
            <span className="font-mono">{card.parent}</span>
          </span>
        ) : null}
        {card.relationCount > 0 ? (
          <span className="inline-flex items-center gap-0.5" title={`${card.relationCount} relations`}>
            <Icon path={mdiLinkVariant} size={0.5} aria-hidden="true" />
            {card.relationCount}
            <span className="sr-only"> relations</span>
          </span>
        ) : null}
      </div>
      {card.referenced_modules.length > 0 || card.labels.length > 0 ? (
        <div className="mt-1.5 flex flex-col gap-1">
          <ChipList values={card.referenced_modules} icon={mdiPuzzleOutline} label="Modules" />
          <ChipList values={card.labels} icon={mdiTagOutline} label="Labels" />
        </div>
      ) : null}
    </Link>
  );
}

// ── Column (virtualized: a 1,000-card column mounts a window, spec "Long column") ──
function Column({ state, wf, cards, search, openKey, note }: { state: string; wf: Workflow; cards: Card[]; search: string; openKey?: string; note?: ReactNode }) {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const v = useVirtualizer({ count: cards.length, getScrollElement: () => bodyRef.current, estimateSize: () => CARD_ESTIMATE, overscan: 6, gap: 8 });
  const label = stateLabel(wf, state);
  const cat = wf.categories[state] ?? "todo";
  const toned = useContext(BoardLook).status;
  const tone = stateTone(wf, state);
  return (
    <section
      aria-label={`${label}, ${cards.length} tickets`}
      className="flex-[0_0_300px] max-w-[300px] bg-[var(--bg-secondary)] border border-[var(--border-primary)] rounded-xl flex flex-col max-h-full min-h-0 board-column"
      style={toned ? { borderTopWidth: 3, borderTopColor: `var(--severity-${tone}-border)` } : undefined}
      data-testid={`ticket-column-${state}`}
      data-tone={toned ? tone : undefined}
    >
      <header className="flex items-center gap-2 px-3 py-2.5 border-b border-[var(--border-primary)]">
        {toned ? (
          <h3 className="m-0 min-w-0 text-[12px]">
            <SettingsStatusPill tone={tone} icon={CATEGORY_ICON[cat]} interactive>
              <span className="truncate">{label}</span>
            </SettingsStatusPill>
          </h3>
        ) : (
          <>
            <Icon path={CATEGORY_ICON[cat]} size={0.6} className="shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
            <h3 className="m-0 truncate text-[12px] font-semibold text-[var(--text-primary)]">{label}</h3>
          </>
        )}
        {label !== state ? <span className="font-mono text-[11px] text-[var(--text-secondary)] hidden lg:inline">{state}</span> : null}
        <span className="ml-auto text-[11px] text-[var(--text-secondary)] tabular-nums">{cards.length}</span>
      </header>
      <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto p-2 max-[900px]:max-h-[70vh]" data-testid={`ticket-column-body-${state}`}>
        {cards.length === 0 ? (
          <p className="m-0 py-3 text-center text-[12px] text-[var(--text-secondary)]">No tickets</p>
        ) : (
          <ol className="relative m-0 list-none p-0" style={{ height: v.getTotalSize() }}>
            {v.getVirtualItems().map((it) => {
              const c = cards[it.index] as Card;
              return (
                <li key={c.key} data-index={it.index} ref={v.measureElement} className="absolute left-0 right-0" style={{ transform: `translateY(${it.start}px)` }}>
                  <TicketCard card={c} search={search} open={c.key === openKey} />
                </li>
              );
            })}
          </ol>
        )}
      </div>
      {note ? <footer className="border-t border-[var(--border-primary)] px-3 py-1.5 text-[11px] text-[var(--text-secondary)]">{note}</footer> : null}
    </section>
  );
}

// ── Facet picker (multi-select = repeated URL key) ────────────────────────────
function FacetPicker({ facet, values, selected, onToggle, labelOf }: { facet: (typeof FACETS)[number]; values: string[]; selected: string[]; onToggle: (v: string) => void; labelOf?: (v: string) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const active = selected.length > 0;
  return (
    <div className="relative" ref={ref} onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        data-testid={`ticket-facet-${facet.id}`}
        className={`${FILTER_CHIP} ${active ? FILTER_ON : FILTER_OFF}`}
        onClick={() => setOpen((o) => !o)}
      >
        {facet.label}
        {active ? <span className="tabular-nums">· {selected.length}</span> : null}
        <Icon path={mdiChevronDown} size={0.5} aria-hidden="true" />
      </button>
      {open ? (
        <fieldset
          className="absolute left-0 z-popover mt-1 max-h-[320px] min-w-[220px] max-w-[320px] overflow-y-auto rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1 shadow-lg"
          data-testid={`ticket-facet-menu-${facet.id}`}
        >
          <legend className="sr-only">{facet.label}</legend>
          {values.map((v) => (
            <label key={v} data-testid={`ticket-facet-option-${facet.id}-${v}`} className="flex min-h-[36px] max-sm:min-h-[44px] cursor-pointer items-center gap-2 rounded-md px-2 text-sm text-[var(--text-primary)] hover:bg-[var(--bg-hover)]">
              <input type="checkbox" checked={selected.includes(v)} onChange={() => onToggle(v)} className="focus-ring" />
              {labelOf ? labelOf(v) : <span className="truncate">{v}</span>}
            </label>
          ))}
        </fieldset>
      ) : null}
    </div>
  );
}

function FilterBar({ cards, shown, wf }: { cards: Card[]; shown: number; wf: Workflow }) {
  const { search, set } = useSearchParamsNav();
  const f = parseFilters(search);
  const look = useContext(BoardLook);
  const facets = FACETS.filter((facet) => facet.id !== "status" || look.statusFilter !== false);
  // Status: every configured state in workflow order (empty ones too); other facets: values present on cards.
  const valuesOf = (facet: (typeof FACETS)[number]) =>
    facet.id === "status" ? [...wf.states] : [...new Set(cards.flatMap((c) => facet.of(c)))].sort((a, b) => a.localeCompare(b));
  const firstDone = wf.states.find((s) => wf.categories[s] === "done");
  const behindClosed = (s: string) => wf.categories[s] === "done" && s !== firstDone;
  const statusLabel = (v: string) =>
    wf.states.includes(v) ? (
      <span className="flex min-w-0 items-center gap-1.5">
        <SettingsStatusPill tone={look.status ? stateTone(wf, v) : CATEGORY_TONE[wf.categories[v] ?? "todo"]} icon={CATEGORY_ICON[wf.categories[v] ?? "todo"]}>
          {stateLabel(wf, v)}
        </SettingsStatusPill>
        {stateLabel(wf, v) !== v ? <span className="whitespace-nowrap font-mono text-[11px] text-[var(--text-secondary)]">{v}</span> : null}
      </span>
    ) : (
      <span className="truncate">{v}</span>
    );
  const facetValueLabel = (facetId: string, v: string) => (facetId === "status" ? stateLabel(wf, v) : v);
  const activePairs = facets.flatMap((facet) => f.facets[facet.id].map((v) => ({ facet, v })));
  const any = f.text !== "" || activePairs.length > 0;
  return (
    <div className="flex flex-col gap-2 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] px-4 py-2" data-testid="ticket-filterbar">
      <div className="flex flex-wrap items-center gap-1.5">
        <label className="relative flex items-center max-sm:w-full">
          <span className="sr-only">Filter by key or title</span>
          <Icon path={mdiMagnify} size={0.6} className="pointer-events-none absolute left-2 text-[var(--text-secondary)]" aria-hidden="true" />
          <input
            type="search"
            value={f.text}
            onChange={(e) => set((q) => (e.target.value ? q.set("q", e.target.value) : q.delete("q")))}
            placeholder="Filter by key or title"
            data-testid="ticket-filter-text"
            className="focus-ring w-[230px] max-sm:w-full min-h-[32px] max-sm:min-h-[44px] rounded border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] pl-7 pr-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
          />
        </label>
        {facets.map((facet) => (
          <FacetPicker
            key={facet.id}
            facet={facet}
            values={[...new Set([...valuesOf(facet), ...f.facets[facet.id]])]}
            selected={f.facets[facet.id]}
            labelOf={facet.id === "status" ? statusLabel : undefined}
            onToggle={(v) =>
              set((q) => {
                const cur = q.getAll(facet.id);
                const adding = !cur.includes(v);
                q.delete(facet.id);
                for (const x of adding ? [...cur, v] : cur.filter((x) => x !== v)) q.append(facet.id, x);
                // A later done-category state only exists behind Show closed: turn it on, visibly.
                if (facet.id === "status" && adding && behindClosed(v)) q.set("closed", "1");
              })
            }
          />
        ))}
        <span className="mx-1 h-[18px] w-px bg-[var(--border-secondary)]" aria-hidden="true" />
        <button
          type="button"
          aria-pressed={f.closed}
          data-testid="ticket-show-closed"
          className={`${FILTER_CHIP} ${f.closed ? FILTER_ON : FILTER_OFF}`}
          onClick={() => set((q) => (f.closed ? q.delete("closed") : q.set("closed", "1")))}
        >
          {f.closed ? <Icon path={mdiCheck} size={0.5} aria-hidden="true" /> : null}
          Show closed
        </button>
        <span className="ml-auto text-[12px] text-[var(--text-secondary)] tabular-nums" role="status" data-testid="ticket-shown-count">
          {shown} {shown === 1 ? "ticket" : "tickets"}
        </span>
      </div>
      {any ? (
        <ul aria-label="Active filters" className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0" data-testid="ticket-active-filters">
          {f.text ? (
            <li>
              <button type="button" className={`${FILTER_CHIP} ${FILTER_ON}`} aria-label={`Remove filter text ${f.text}`} onClick={() => set((q) => q.delete("q"))}>
                “{f.text}” <Icon path={mdiClose} size={0.5} aria-hidden="true" />
              </button>
            </li>
          ) : null}
          {activePairs.map(({ facet, v }) => (
            <li key={`${facet.id}=${v}`}>
              <button
                type="button"
                className={`${FILTER_CHIP} ${FILTER_ON}`}
                aria-label={`Remove filter ${facet.label} ${v}`}
                data-testid={`ticket-active-${facet.id}-${v}`}
                onClick={() =>
                  set((q) => {
                    const cur = q.getAll(facet.id).filter((x) => x !== v);
                    q.delete(facet.id);
                    for (const x of cur) q.append(facet.id, x);
                  })
                }
              >
                {facet.label.toLowerCase()}: {facetValueLabel(facet.id, v)} <Icon path={mdiClose} size={0.5} aria-hidden="true" />
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              className="focus-ring min-h-[32px] max-sm:min-h-[44px] px-2 text-[12px] font-semibold text-[var(--text-primary)] underline"
              onClick={() =>
                set((q) => {
                  q.delete("q");
                  for (const facet of FACETS) q.delete(facet.id);
                })
              }
            >
              Clear filters
            </button>
          </li>
        </ul>
      ) : null}
    </div>
  );
}

// ── Detail panel ──────────────────────────────────────────────────────────────
function Section({ title, count, children, testId }: { title: string; count?: number; children: ReactNode; testId?: string }) {
  return (
    <section className="flex flex-col gap-1.5" data-testid={testId}>
      <h4 className="m-0 text-[12px] font-semibold text-[var(--text-secondary)]">
        {title}
        {count !== undefined ? <span className="ml-1 font-normal tabular-nums">{count}</span> : null}
      </h4>
      {children}
    </section>
  );
}

/** http(s) → link; LFS / repo refs → copyable text; any other scheme → plain text (spec "Safe links"). */
function SafeLocation({ location }: { location: string }) {
  if (/^https?:\/\//i.test(location))
    return (
      <a href={location} target="_blank" rel="noreferrer noopener" className="focus-ring inline-flex min-h-6 items-center break-all text-[var(--text-primary)] underline">
        {location}
      </a>
    );
  if (location.startsWith("attachments/") || location.startsWith("repo:"))
    return (
      <span className="inline-flex min-w-0 items-center gap-1">
        <code className="truncate font-mono text-[12px] text-[var(--text-primary)]">{location}</code>
        <button type="button" className={SMALL_BTN} aria-label={`Copy path ${location}`} onClick={() => void copyText(location)}>
          <Icon path={mdiContentCopy} size={0.5} aria-hidden="true" />
        </button>
      </span>
    );
  return <span className="break-all text-[var(--text-secondary)]">{location}</span>;
}

const ERROR_TEXT: Record<string, { tone: "warning" | "error"; title: string; remedy: string; retry?: boolean }> = {
  tix_missing: { tone: "error", title: "The dashboard's bundled tix is missing.", remedy: "Reinstall or update the dashboard." },
  tix_timeout: { tone: "warning", title: "tix took longer than 10 s to read this ticket.", remedy: "Try again.", retry: true },
  detail_too_large: { tone: "warning", title: "This ticket is too large to show here.", remedy: "Open it in a terminal:" },
  tix_failed: { tone: "warning", title: "tix could not show this ticket.", remedy: "Open it in a terminal:" },
};

const OMITTED_LABEL: Record<PartialDetail["omitted"][number], string> = {
  history: "history",
  changes: "OpenSpec changes",
  prs: "pull requests",
  commits: "commits",
  attachments: "attachments",
};
const andList = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const n = (x: number) => x.toLocaleString("en");

/** PROPOSED (2026-12-08): too large, but part of it could be read — say what is shown and what is not, first. */
function PartialNotice({ partial, ticketKey }: { partial: PartialDetail; ticketKey: string }) {
  const shown = [
    "the fields",
    partial.description ? "the start of the description" : "the description",
    "the relations",
    partial.comments.total === 0
      ? ""
      : partial.comments.shown < partial.comments.total
        ? `the latest ${n(partial.comments.shown)} of ${n(partial.comments.total)} comments`
        : partial.comments.total === 1
          ? "the comment"
          : `all ${n(partial.comments.total)} comments`,
  ].filter(Boolean);
  return (
    <SettingsNotice tone="warning" testId="ticket-detail-partial">
      <p className="m-0 font-semibold">This ticket is too large to show everything here.</p>
      <p className="m-0">
        Shown: {andList(shown)}. Not shown: {andList(partial.omitted.map((o) => OMITTED_LABEL[o]))}.
      </p>
      <p className="m-0 mt-1">See the whole ticket in a terminal:</p>
      <ul className="m-0 mt-1.5 list-none p-0">
        <CopyCommand command={`tix show ${ticketKey}`} />
      </ul>
    </SettingsNotice>
  );
}

function DetailPanel({ ticketKey, wf, card, search }: { ticketKey: string; wf: Workflow; card?: Card; search: string }) {
  const look = useContext(BoardLook);
  const host = useAppHost();
  const cwd = useFolderCwd();
  const Markdown = useUiPrimitive(UI_PRIMITIVE_KEYS.markdownContent);
  const [res, setRes] = useState<{ status: number; body: TicketResponse & { code?: string; message?: string } } | null>(null);
  const [tick, setTick] = useState(0);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    let live = true;
    setRes(null);
    void getJson<TicketResponse & { code?: string; message?: string }>(host.api.fetch, `${API}/ticket?cwd=${encodeURIComponent(cwd)}&key=${ticketKey}`).then((r) => live && setRes(r));
    return () => {
      live = false;
    };
  }, [host, cwd, ticketKey, tick]);
  useEffect(() => {
    headingRef.current?.focus();
  }, [ticketKey]);
  const closeHref = `/${search ? `?${search}` : ""}`;
  const c = res?.body.card ?? card;
  const usePartial = look.partial !== false;
  const show = res?.body.partial && !usePartial ? undefined : res?.body.show;
  const partial = usePartial ? res?.body.partial : undefined;
  const err = partial ? undefined : res?.body.detailError;
  const busy = res?.status === 503;
  const unreadable = res?.status === 404 && res.body.code === "unreadable_ticket";
  return (
    <aside
      aria-labelledby="ticket-detail-title"
      data-testid="ticket-detail"
      className="flex min-h-0 w-[480px] shrink-0 flex-col border-l border-[var(--border-primary)] bg-[var(--bg-secondary)] max-[900px]:absolute max-[900px]:inset-0 max-[900px]:z-10 max-[900px]:w-auto max-[900px]:border-l-0"
    >
      <div className="flex items-start gap-2 border-b border-[var(--border-primary)] px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[12px] font-semibold text-[var(--text-secondary)]">{ticketKey}</span>
            {c ? (
              <SettingsStatusPill tone={look.status ? stateTone(wf, c.status) : CATEGORY_TONE[wf.categories[c.status] ?? "todo"]} testId="ticket-detail-status">
                {stateLabel(wf, c.status)}
              </SettingsStatusPill>
            ) : null}
          </div>
          <h2 id="ticket-detail-title" ref={headingRef} tabIndex={-1} className="m-0 mt-1 text-lg font-semibold text-[var(--text-primary)] outline-none">
            {c?.title ?? (unreadable ? "Ticket could not be read" : "Loading…")}
          </h2>
        </div>
        <Link href={closeHref} aria-label="Close ticket detail" data-testid="ticket-detail-close" className="focus-ring inline-flex size-11 sm:size-8 shrink-0 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]">
          <Icon path={mdiClose} size={0.7} aria-hidden="true" />
        </Link>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-3" aria-busy={res === null}>
        {unreadable ? (
          <SettingsNotice tone="error" testId="ticket-unreadable" remedies={[{ icon: mdiConsoleLine, content: <>Run <code className="font-mono">tix validate</code> in a terminal to see every problem.</> }]}>
            <p className="m-0 font-semibold">{ticketKey} could not be read.</p>
            <p className="m-0">{res?.body.message}</p>
          </SettingsNotice>
        ) : null}
        {partial ? <PartialNotice partial={partial} ticketKey={ticketKey} /> : null}
        {c ? (
          <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-[12px]" data-testid="ticket-detail-fields">
            <dt className="text-[var(--text-secondary)]">Type</dt>
            <dd className="m-0 text-[var(--text-primary)]">{c.type}</dd>
            <dt className="text-[var(--text-secondary)]">Priority</dt>
            <dd className="m-0 text-[var(--text-primary)]">{look.priority ? <PriorityChip priority={c.priority} /> : c.priority}</dd>
            <dt className="text-[var(--text-secondary)]">Assignee</dt>
            <dd className="m-0 text-[var(--text-primary)]">{c.assignee || "Unassigned"}</dd>
            {c.parent ? (
              <>
                <dt className="text-[var(--text-secondary)]">Parent</dt>
                <dd className="m-0">
                  <Link href={`/${c.parent}${search ? `?${search}` : ""}`} className="focus-ring inline-flex min-h-6 items-center font-mono text-[var(--text-primary)] underline">
                    {c.parent}
                  </Link>
                </dd>
              </>
            ) : null}
            <dt className="text-[var(--text-secondary)]">Components</dt>
            <dd className="m-0 text-[var(--text-primary)]">{c.components.join(", ") || "—"}</dd>
            <dt className="text-[var(--text-secondary)]">Modules</dt>
            <dd className="m-0 text-[var(--text-primary)]">{c.referenced_modules.join(", ") || "—"}</dd>
            <dt className="text-[var(--text-secondary)]">Labels</dt>
            <dd className="m-0 text-[var(--text-primary)]">{c.labels.join(", ") || "—"}</dd>
            <dt className="text-[var(--text-secondary)]">Created</dt>
            <dd className="m-0 text-[var(--text-primary)] tabular-nums">{c.created}</dd>
          </dl>
        ) : null}
        {busy ? (
          <SettingsNotice tone="info" testId="ticket-detail-busy" onRetry={() => setTick((t) => t + 1)} retryTestId="ticket-detail-retry">
            <p className="m-0 font-semibold">The dashboard is busy reading other tickets.</p>
            <p className="m-0">The fields above come from the board. Retry to load comments and history.</p>
          </SettingsNotice>
        ) : null}
        {err && ERROR_TEXT[err] ? (
          <SettingsNotice tone={ERROR_TEXT[err].tone} testId={`ticket-detail-error-${err}`} onRetry={ERROR_TEXT[err].retry ? () => setTick((t) => t + 1) : undefined}>
            <p className="m-0 font-semibold">
              {ERROR_TEXT[err].title}
              {res?.body.tixCode ? (
                <>
                  {" "}
                  (<code className="font-mono">{res.body.tixCode}</code>)
                </>
              ) : null}
            </p>
            <p className="m-0">{ERROR_TEXT[err].remedy}</p>
            {err === "tix_failed" || err === "detail_too_large" ? (
              <ul className="m-0 mt-1.5 list-none p-0">
                <CopyCommand command={`tix show ${ticketKey}`} />
              </ul>
            ) : null}
          </SettingsNotice>
        ) : null}
        {c ? (
          <CommandsBlock card={c} wf={wf} />
        ) : null}
        {show?.description ? (
          <Section title="Description" testId="ticket-description">
            <div className="text-sm text-[var(--text-primary)]">
              <Markdown content={show.description} />
            </div>
            {partial?.description ? (
              <p className="m-0 mt-2 border-t border-dashed border-[var(--border-secondary)] pt-2 text-[12px] text-[var(--text-secondary)]" data-testid="ticket-description-shortened">
                Description shortened here: first {n(partial.description.shown)} of {n(partial.description.total)} characters.
              </p>
            ) : null}
          </Section>
        ) : null}
        {show?.relations && Object.keys(show.relations).length ? (
          <Section title="Relations" testId="ticket-relations">
            <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-[12px]">
              {Object.entries(show.relations).map(([dir, keys]) => (
                <div key={dir} className="contents">
                  <dt className="font-mono text-[var(--text-secondary)]">{dir}</dt>
                  <dd className="m-0 flex flex-wrap gap-1.5">
                    {keys.map((k) =>
                      k.startsWith((ticketKey.split("-")[0] ?? "") + "-") ? (
                        <Link key={k} href={`/${k}${search ? `?${search}` : ""}`} className="focus-ring inline-flex min-h-6 items-center font-mono text-[var(--text-primary)] underline">
                          {k}
                        </Link>
                      ) : (
                        <span key={k} className="font-mono text-[var(--text-secondary)]" title="Ticket in another project">
                          {k}
                        </span>
                      ),
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </Section>
        ) : null}
        {show?.changes?.length ? (
          <Section title="OpenSpec changes" count={show.changes.length} testId="ticket-changes">
            <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[12px]">
              {show.changes.map((p) => (
                <li key={p}>
                  <button type="button" className="focus-ring inline-flex min-h-6 items-center font-mono text-[var(--text-primary)] underline" onClick={() => host.navigateDashboard(`/folder/${encodeURIComponent(cwd)}/openspec`)}>
                    {p.split("/").pop()}
                  </button>
                  <span className="ml-1 text-[var(--text-secondary)]">opens on the OpenSpec board</span>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
        {show?.prs?.length || show?.commits?.length ? (
          <Section title="Pull requests and commits" testId="ticket-prs">
            <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[12px]">
              {show?.prs?.map((u) => (
                <li key={u}>
                  <SafeLocation location={u} />
                </li>
              ))}
              {show?.commits?.map((cm) => (
                <li key={cm.sha} className="flex items-center gap-1">
                  <span className="font-mono text-[var(--text-secondary)]">
                    {cm.repo}@{cm.sha}
                  </span>
                  <SafeLocation location={cm.url} />
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
        {show?.attachments?.length ? (
          <Section title="Attachments" count={show.attachments.length} testId="ticket-attachments">
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12px]">
              {show.attachments.map((a) => (
                <li key={a.id} className="flex min-w-0 flex-col">
                  <span className="text-[var(--text-primary)]">
                    {a.name} <span className="text-[var(--text-secondary)]">· {a.type} · {Math.round(a.size / 1024)} KB</span>
                  </span>
                  <SafeLocation location={a.location} />
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
        {c ? (
          <Section title="Comments" count={partial ? partial.comments.total : (show?.comments?.length ?? c.commentCount)} testId="ticket-comments">
            {partial && partial.comments.shown < partial.comments.total ? (
              <p className="m-0 mb-2 text-[12px] text-[var(--text-secondary)]" data-testid="ticket-comments-latest">
                Latest {n(partial.comments.shown)} of {n(partial.comments.total)} comments.
              </p>
            ) : null}
            {show?.comments ? (
              <ol className="m-0 flex list-none flex-col gap-2 p-0">
                {show.comments.map((cm) => (
                  <li key={cm.id} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] p-2.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                      <span className="font-semibold text-[var(--text-primary)]">{cm.author}</span>
                      <span className="tabular-nums">{cm.at}</span>
                      {cm.themes.map((t) => (
                        <span key={t} className={CHIP}>
                          {t}
                        </span>
                      ))}
                    </div>
                    <div className="mt-1 text-sm text-[var(--text-primary)]">
                      <Markdown content={cm.body} />
                    </div>
                    {cm.shortened ? <p className="m-0 mt-1 text-[12px] text-[var(--text-secondary)]">Comment shortened here.</p> : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="m-0 text-[12px] text-[var(--text-secondary)]" data-testid="ticket-comments-from-card">
                {c.commentCount} comments. Open the ticket with <code className="font-mono">tix show {ticketKey}</code> to read them.
              </p>
            )}
          </Section>
        ) : null}
        {show?.events?.length ? (
          <Section title="History" count={show.events.length} testId="ticket-history">
            <ol className="m-0 flex list-none flex-col gap-1 p-0 text-[12px]">
              {show.events
                .slice()
                .reverse()
                .map((e) => (
                  <li key={`${e.ts}-${e.kind}`} className="flex gap-2">
                    <time className="shrink-0 tabular-nums text-[var(--text-secondary)]" dateTime={e.ts}>
                      {e.ts.slice(0, 16).replace("T", " ")}
                    </time>
                    <span className="text-[var(--text-primary)]">
                      {e.by}{" "}
                      {e.kind === "move"
                        ? `moved ${stateLabel(wf, e.from ?? "")} → ${stateLabel(wf, e.to ?? "")}`
                        : e.kind === "create"
                          ? `created in ${stateLabel(wf, e.to ?? "")}`
                          : e.kind === "assign"
                            ? `assigned ${e.to}`
                            : e.kind === "link"
                              ? `linked ${e.direction} ${e.target}`
                              : e.kind}
                    </span>
                  </li>
                ))}
            </ol>
          </Section>
        ) : null}
        {res?.body.tixVersion ? <p className="m-0 border-t border-[var(--border-primary)] pt-2 text-[11px] text-[var(--text-secondary)]">Detail by the dashboard's bundled {res.body.tixVersion}</p> : null}
      </div>
    </aside>
  );
}

// ── Board ─────────────────────────────────────────────────────────────────────
function Skeleton() {
  return (
    <div aria-busy="true" className="flex flex-1 gap-3 p-4" data-testid="ticket-board-loading">
      <span role="status" className="sr-only">
        Loading tickets
      </span>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex w-[300px] flex-col gap-2 rounded-xl border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-2">
          {[0, 1, 2].map((k) => (
            <div key={k} className="h-[88px] rounded-md bg-[var(--bg-tertiary)] animate-pulse motion-reduce:animate-none" />
          ))}
        </div>
      ))}
    </div>
  );
}

function BoardApp() {
  const host = useAppHost();
  const cwd = useFolderCwd();
  const search = useSearch();
  const f = parseFilters(search);
  const [, params] = useRoute("/:key");
  const openKey = params?.key && KEY_RE.test(params.key) ? params.key : undefined;
  const [res, setRes] = useState<{ status: number; body: BoardResponse & { code?: string } } | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    host.setTitle("Tickets");
    host.setActions([{ id: "refresh", label: "Refresh", onSelect: () => setTick((t) => t + 1) }]);
  }, [host]);
  useEffect(() => {
    let live = true;
    void getJson<BoardResponse & { code?: string }>(host.api.fetch, `${API}/board?cwd=${encodeURIComponent(cwd)}${f.closed ? "&closed=1" : ""}`).then((r) => {
      if (!live) return;
      setRes(r);
      setStore({ board: r.status === 200 ? r.body : null, reload: () => setTick((t) => t + 1) });
    });
    return () => {
      live = false;
    };
  }, [host, cwd, f.closed, tick]);

  const board = res?.status === 200 ? res.body : null;
  const wf = board?.workflow;
  const visible = useMemo(() => (board ? board.cards.filter((c) => matches(c, f)) : []), [board, search]);
  if (!res) return <Skeleton />;
  if (res.status === 404 && res.body.code === "not_a_ticket_repo")
    return (
      <div className="p-6">
        <div className="mx-auto max-w-[520px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] p-4" data-testid="ticket-board-not-a-repo">
          <p className="m-0 text-sm font-semibold text-[var(--text-primary)]">No tickets in this folder</p>
          <p className="m-0 mt-1 text-sm text-[var(--text-secondary)]">
            This folder has a <code className="font-mono">tickets/</code> directory but no <code className="font-mono">tickets/config.yaml</code>. Run <code className="font-mono">tix init</code> in a terminal to start a ticket tree.
          </p>
        </div>
      </div>
    );
  if (board?.configError)
    return (
      <div className="p-4">
        <SettingsNotice tone="error" testId="ticket-board-config-error" remedies={[{ icon: mdiConsoleLine, content: <>Run <code className="font-mono">tix validate</code> in a terminal to see what is wrong.</> }]}>
          <p className="m-0 font-semibold">tickets/config.yaml could not be read, so the board has no columns.</p>
          <p className="m-0">{board.configError}</p>
        </SettingsNotice>
      </div>
    );
  if (!board || !wf) return <div className="p-4 text-sm text-[var(--text-secondary)]">The board could not be loaded.</div>;

  const firstDone = wf.states.find((s) => wf.categories[s] === "done");
  const statusSel = f.facets.status;
  // A status filter narrows the board to the chosen columns (configured order); otherwise the default set.
  const columns = wf.states.filter((s) => (f.closed || wf.categories[s] !== "done" || s === firstDone) && (statusSel.length === 0 || statusSel.includes(s)));
  const byState = (s: string) => visible.filter((c) => c.status === s).sort(compareCards);
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="ticket-board">
      <FilterBar cards={board.cards} shown={visible.length} wf={wf} />
      <div className="relative flex min-h-0 flex-1">
        {visible.length === 0 && board.cards.length > 0 ? (
          <div className="flex-1 p-6">
            <div className="mx-auto max-w-[520px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] p-4" data-testid="ticket-board-no-match">
              <p className="m-0 text-sm font-semibold text-[var(--text-primary)]">No tickets match these filters</p>
              <p className="m-0 mt-1 text-sm text-[var(--text-secondary)]">A value from the link may not exist in this folder. Remove a filter to see more tickets.</p>
            </div>
          </div>
        ) : (
          <div className="board-columns flex min-h-0 flex-1 items-start gap-3 overflow-x-auto p-4" data-testid="ticket-columns">
            {columns.map((s) => (
              <Column
                key={s}
                state={s}
                wf={wf}
                cards={byState(s)}
                search={search}
                openKey={openKey}
                note={s === firstDone && !f.closed ? "Done in the last 14 days. Show closed for older." : undefined}
              />
            ))}
          </div>
        )}
        {openKey ? <DetailPanel ticketKey={openKey} wf={wf} card={board.cards.find((c) => c.key === openKey)} search={search} /> : null}
      </div>
    </div>
  );
}

// ── Top-bar context: git header + read errors (spec "Git header", "Read errors") ──
function ReadErrors({ board }: { board: BoardResponse }) {
  const [open, setOpen] = useState(false);
  const n = board.diagnosticsTotal;
  if (n === 0) return null;
  const more = n - board.diagnostics.length;
  return (
    <div className="relative" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <button
        type="button"
        aria-expanded={open}
        data-testid="ticket-read-errors"
        onClick={() => setOpen((o) => !o)}
        className="focus-ring inline-flex min-h-[32px] max-sm:min-h-[44px] items-center gap-1 rounded-full border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] px-2 text-[12px] font-semibold text-[var(--severity-warning-fg)]"
      >
        <Icon path={mdiAlertOutline} size={0.55} aria-hidden="true" />
        {n} {n === 1 ? "ticket" : "tickets"} could not be read
      </button>
      {open ? (
        <div className="absolute left-0 z-popover mt-1 w-[360px] max-w-[calc(100vw-2rem)] rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-2 shadow-lg" data-testid="ticket-read-errors-list">
          <ol tabIndex={0} aria-label="Tickets that could not be read" className="focus-ring m-0 flex max-h-[320px] list-none flex-col gap-1 overflow-y-auto rounded p-0 text-[12px]">
            {board.diagnostics.map((d) => (
              <li key={d.key} className="flex gap-2">
                <span className="shrink-0 font-mono font-semibold text-[var(--text-primary)]">{d.key}</span>
                <span className="min-w-0 text-[var(--text-secondary)]">{d.message}</span>
              </li>
            ))}
          </ol>
          {more > 0 ? (
            <p className="m-0 mt-2 border-t border-[var(--border-primary)] pt-2 text-[12px] text-[var(--text-secondary)]" data-testid="ticket-read-errors-more">
              and {more} more — run <code className="font-mono text-[var(--text-primary)]">tix validate</code>
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function HeaderContext() {
  const host = useAppHost();
  const cwd = host.folder?.cwd ?? "";
  const board = useStore();
  const [h, setH] = useState<HeaderResponse | null>(null);
  const [showKeys, setShowKeys] = useState(false);
  useEffect(() => {
    let live = true;
    const load = () => void getJson<HeaderResponse>(host.api.fetch, `${API}/header?cwd=${encodeURIComponent(cwd)}`).then((r) => live && r.status === 200 && setH(r.body));
    load();
    const t = setInterval(load, 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [host, cwd]);
  const pill = "inline-flex min-h-[32px] max-sm:min-h-[44px] items-center gap-1 rounded-full border px-2 text-[12px] font-semibold whitespace-nowrap";
  return (
    <div className="flex flex-wrap items-center gap-1.5 min-w-0" data-testid="ticket-header">
      {h?.branch ? (
        <span className={`${pill} max-md:hidden border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)] font-mono font-normal`} title={`Current branch ${h.branch}`}>
          <Icon path={mdiSourceBranch} size={0.55} aria-hidden="true" />
          <span className="sr-only">Branch </span>
          <span className="max-w-[220px] truncate">{h.branch}</span>
        </span>
      ) : null}
      {h?.uncommitted?.length ? (
        <div className="relative">
          <button type="button" aria-expanded={showKeys} onClick={() => setShowKeys((s) => !s)} data-testid="ticket-uncommitted" className={`focus-ring ${pill} border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)]`}>
            <span className="sm:hidden">{h.uncommitted.length} uncommitted</span>
            <span className="max-sm:hidden">
              {h.uncommitted.length} {h.uncommitted.length === 1 ? "ticket" : "tickets"} changed, not committed
            </span>
          </button>
          {showKeys ? (
            <ul className="absolute left-0 z-popover mt-1 m-0 flex min-w-[160px] list-none flex-col gap-1 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-2 shadow-lg" data-testid="ticket-uncommitted-keys">
              {h.uncommitted.map((k) => (
                <li key={k} className="font-mono text-[12px] text-[var(--text-primary)]">
                  {k}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {h?.defaultBranchNewer ? (
        <span className={`${pill} border-[var(--severity-info-border)] bg-[var(--severity-info-bg)] text-[var(--severity-info-fg)]`} data-testid="ticket-default-newer">
          <Icon path={mdiSourceBranch} size={0.55} aria-hidden="true" />
          <span className="sm:hidden">Newer on default branch</span>
          <span className="max-sm:hidden">Default branch has newer ticket changes</span>
        </span>
      ) : null}
      {h && !h.liveUpdates ? (
        <span className={`${pill} border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]`} data-testid="ticket-live-off">
          <Icon path={mdiSyncOff} size={0.55} aria-hidden="true" />
          Live updates off
          <button type="button" className="focus-ring -mr-1 ml-0.5 inline-flex items-center gap-0.5 rounded-full px-1 underline" onClick={() => store.reload()} data-testid="ticket-live-refresh">
            <Icon path={mdiRefresh} size={0.5} aria-hidden="true" />
            Refresh
          </button>
        </span>
      ) : null}
      {board ? <ReadErrors board={board} /> : null}
    </div>
  );
}

export const ticketBoardApp = defineDashboardApp({ id: "ticket-boardui", title: "Tickets", App: BoardApp, HeaderContext });
