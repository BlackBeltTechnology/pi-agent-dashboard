/** Columns and cards. A column mounts only the cards in view (spec "Responsive and accessible"). */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiAccountOutline, mdiCommentOutline, mdiLinkVariant, mdiPuzzleOutline, mdiTagOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { memo, useRef } from "react";
import { Link } from "wouter";
import type { Card, Workflow } from "../shared/types.js";
import { type BoardColumn, doneStates, type LoadedBoard, stateLabel, stateTone } from "./board-logic.js";
import { Chip, ChipList, PriorityBadge, StatusPill } from "./parts.js";

/** Height of a card before it is measured. */
const CARD_HEIGHT = 112;

/** Path of a ticket's panel under the board, with the filters kept. */
export const ticketHref = (key: string, search: string): string => `/${key}${search ? `?${search}` : ""}`;

const TicketCard = memo(function TicketCard({ card, priorities, search, open }: { card: Card; priorities: readonly string[]; search: string; open: boolean }) {
  const t = useT();
  return (
    <Link
      href={ticketHref(card.key, search)}
      draggable={false}
      data-testid={`ticket-card-${card.key}`}
      aria-current={open ? "true" : undefined}
      className={`focus-ring block rounded-[10px] border px-2.5 py-2 text-left no-underline ${
        open ? "border-[var(--accent)] bg-[var(--accent-soft)]" : "border-[var(--border-subtle)] bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)]"
      }`}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span className="font-mono text-[11px] font-semibold text-[var(--text-secondary)]">{card.key}</span>
        {card.type ? <Chip>{card.type}</Chip> : null}
        <PriorityBadge priorities={priorities} priority={card.priority} />
        <span className="ml-auto inline-flex items-center gap-0.5 text-[11px] text-[var(--text-secondary)]">
          <Icon path={mdiCommentOutline} size={0.5} aria-hidden="true" />
          {card.commentCount}
          <span className="sr-only"> {t("comments", undefined, "comments")}</span>
        </span>
      </div>
      <div className="mt-1 line-clamp-2 text-[12px] font-semibold text-[var(--text-primary)]">{card.title}</div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--text-secondary)]">
        <span className="inline-flex min-w-0 items-center gap-0.5">
          <Icon path={mdiAccountOutline} size={0.5} aria-hidden="true" />
          <span className="truncate">{card.assignee || t("unassigned", undefined, "Unassigned")}</span>
        </span>
        {card.parent ? (
          <span>
            <span aria-hidden="true">↑ </span>
            <span className="sr-only">{t("parent", undefined, "Parent")} </span>
            <span className="font-mono">{card.parent}</span>
          </span>
        ) : null}
        {card.relationCount > 0 ? (
          <span className="inline-flex items-center gap-0.5">
            <Icon path={mdiLinkVariant} size={0.5} aria-hidden="true" />
            {card.relationCount}
            <span className="sr-only"> {t("relationsCount", undefined, "relations")}</span>
          </span>
        ) : null}
      </div>
      {card.referenced_modules.length > 0 || card.labels.length > 0 ? (
        <div className="mt-1.5 flex flex-col gap-1">
          <ChipList values={card.referenced_modules} icon={mdiPuzzleOutline} label={t("modules", undefined, "Modules")} />
          <ChipList values={card.labels} icon={mdiTagOutline} label={t("labels", undefined, "Labels")} />
        </div>
      ) : null}
    </Link>
  );
});

interface ColumnsProps {
  board: LoadedBoard;
  columns: BoardColumn[];
  closed: boolean;
  search: string;
  openKey: string | undefined;
}

function Column({ state, cards, workflow, priorities, search, openKey, note }: BoardColumn & { workflow: Workflow; priorities: readonly string[]; search: string; openKey: string | undefined; note: string | undefined }) {
  const t = useT();
  const body = useRef<HTMLDivElement | null>(null);
  const virtual = useVirtualizer({
    count: cards.length,
    getScrollElement: () => body.current,
    getItemKey: (i) => cards[i].key,
    estimateSize: () => CARD_HEIGHT,
    overscan: 6,
    gap: 8,
  });
  const label = stateLabel(workflow, state);
  const tone = stateTone(workflow, state);
  return (
    <section
      aria-label={t("columnLabel", { label, count: cards.length }, "{label}, tickets: {count}")}
      className="board-column flex max-h-full min-h-0 max-w-[300px] flex-[0_0_300px] flex-col rounded-xl border border-[var(--border-primary)] bg-[var(--bg-secondary)]"
      style={{ borderTopWidth: 3, borderTopColor: `var(--severity-${tone}-border)` }}
      data-testid={`ticket-column-${state}`}
      data-tone={tone}
    >
      <header className="flex items-center gap-2 border-b border-[var(--border-primary)] px-3 py-2.5">
        <h3 className="m-0 min-w-0 text-[12px]">
          <StatusPill workflow={workflow} state={state} interactive />
        </h3>
        {label === state ? null : <span className="hidden font-mono text-[11px] text-[var(--text-secondary)] lg:inline">{state}</span>}
        <span className="ml-auto text-[11px] tabular-nums text-[var(--text-secondary)]">{cards.length}</span>
      </header>
      <div ref={body} className="min-h-0 flex-1 overflow-y-auto p-2 max-[900px]:max-h-[70vh]" data-testid={`ticket-column-body-${state}`}>
        {cards.length === 0 ? (
          <p className="m-0 py-3 text-center text-[12px] text-[var(--text-secondary)]">{t("noTickets", undefined, "No tickets")}</p>
        ) : (
          <ol className="relative m-0 list-none p-0" style={{ height: virtual.getTotalSize() }}>
            {virtual.getVirtualItems().map(({ index, key, start }) => (
              <li key={key} data-index={index} ref={virtual.measureElement} className="absolute left-0 right-0" style={{ transform: `translateY(${start}px)` }}>
                <TicketCard card={cards[index]} priorities={priorities} search={search} open={cards[index].key === openKey} />
              </li>
            ))}
          </ol>
        )}
      </div>
      {note ? <footer className="border-t border-[var(--border-primary)] px-3 py-1.5 text-[11px] text-[var(--text-secondary)]">{note}</footer> : null}
    </section>
  );
}

export function Columns({ board, columns, closed, search, openKey }: ColumnsProps) {
  const t = useT();
  const firstDone = doneStates(board.workflow)[0];
  return (
    <div className="board-columns flex min-h-0 flex-1 items-start gap-3 overflow-x-auto p-4" data-testid="ticket-columns">
      {columns.map((column) => (
        <Column
          key={column.state}
          {...column}
          workflow={board.workflow}
          priorities={board.priorities}
          search={search}
          openKey={openKey}
          note={column.state === firstDone && !closed ? t("doneWindow", undefined, "Done in the last 14 days. Show closed for older.") : undefined}
        />
      ))}
    </div>
  );
}
