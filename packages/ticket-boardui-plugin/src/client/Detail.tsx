/** The panel of one ticket (mocks `2026-12-03-ticket-detail`, `2026-12-08-ticket-too-large-partial`). */
import { SafeLink, SettingsNotice, useT, useUiPrimitive } from "@blackbelt-technology/dashboard-plugin-runtime";
import { folderRouteHref, UI_PRIMITIVE_KEYS } from "@blackbelt-technology/dashboard-plugin-runtime/sdk";
import { useAppHost } from "@blackbelt-technology/pi-dashboard-app-kit/react";
import { mdiClose, mdiConsoleLine } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { TICKET_KEY } from "../shared/keys.js";
import type { Card, DetailError, PartialDetail, TicketResponse } from "../shared/types.js";
import { type Answer, fetcherOf, getTicket } from "./api.js";
import { currentName, type LoadedBoard, stateLabel } from "./board-logic.js";
import { ticketHref } from "./Columns.js";
import { type Comment, type HistoryEvent, locationKind, type Sections, sectionsOf } from "./detail-sections.js";
import { Chip, CommandRow, CopyButton, PriorityBadge, StatusPill } from "./parts.js";

const LINK = "focus-ring inline-flex min-h-6 items-center break-all text-[var(--text-primary)] underline";
const QUIET = "text-[var(--text-secondary)]";
const LIST = "m-0 flex list-none flex-col gap-1 p-0 text-[12px]";

function Section({ title, count, testId, children }: { title: string; count?: number; testId: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5" data-testid={testId}>
      <h3 className="m-0 text-[12px] font-semibold text-[var(--text-secondary)]">
        {title}
        {count === undefined ? null : <span className="ml-1 font-normal tabular-nums">{count}</span>}
      </h3>
      {children}
    </section>
  );
}

const ExternalLink = ({ href, children = href }: { href: string; children?: ReactNode }) => (
  <SafeLink href={href} target="_blank" className={LINK}>
    {children}
  </SafeLink>
);

function Location({ location }: { location: string }) {
  const t = useT();
  const kind = locationKind(location);
  if (kind === "link") return <ExternalLink href={location} />;
  if (kind === "text") return <span className={`break-all ${QUIET}`}>{location}</span>;
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <code className="truncate font-mono text-[12px] text-[var(--text-primary)]">{location}</code>
      <CopyButton text={location} label={t("copyPath", { path: location }, "Copy path {path}")}>
        {() => null}
      </CopyButton>
    </span>
  );
}

function Fields({ card, priorities, search }: { card: Card; priorities: readonly string[]; search: string }) {
  const t = useT();
  const list = (values: readonly string[]) => values.join(", ") || "—";
  const rows: [string, ReactNode][] = [
    [t("type", undefined, "Type"), card.type || "—"],
    [t("priorityField", undefined, "Priority"), card.priority ? <PriorityBadge priorities={priorities} priority={card.priority} /> : "—"],
    [t("assignee", undefined, "Assignee"), card.assignee || t("unassigned", undefined, "Unassigned")],
    ...(card.parent
      ? ([
          [
            t("parent", undefined, "Parent"),
            TICKET_KEY.test(card.parent) ? (
              <Link href={ticketHref(card.parent, search)} className={`${LINK} font-mono`}>
                {card.parent}
              </Link>
            ) : (
              card.parent
            ),
          ],
        ] as [string, ReactNode][])
      : []),
    [t("components", undefined, "Components"), list(card.components)],
    [t("modules", undefined, "Modules"), list(card.referenced_modules)],
    [t("labels", undefined, "Labels"), list(card.labels)],
    [t("created", undefined, "Created"), card.created || "—"],
    ...(card.resolved ? ([[t("resolved", undefined, "Resolved"), card.resolved]] as [string, ReactNode][]) : []),
  ];
  return (
    <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-[12px]" data-testid="ticket-detail-fields">
      {rows.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className={QUIET}>{name}</dt>
          <dd className="m-0 text-[var(--text-primary)]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const joined = (words: string[], and: string): string => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} ${and} ${words.at(-1)}`);

/** Says first what a too-large ticket shows here and what it does not. */
function PartialNotice({ partial, ticketKey }: { partial: PartialDetail; ticketKey: string }) {
  const t = useT();
  const and = t("and", undefined, "and");
  const { shown, total } = partial.comments;
  const comments = shown < total ? t("partLatestComments", { shown, total }, "the latest {shown} of {total} comments") : t("partAllComments", { total }, "all comments ({total})");
  const omitted: Record<string, string> = {
    history: t("partHistory", undefined, "history"),
    changes: t("partChanges", undefined, "OpenSpec changes"),
    prs: t("partPrs", undefined, "pull requests"),
    commits: t("partCommits", undefined, "commits"),
    attachments: t("partAttachments", undefined, "attachments"),
  };
  const parts = [
    t("partFields", undefined, "the fields"),
    partial.description ? t("partDescriptionStart", undefined, "the start of the description") : t("partDescription", undefined, "the description"),
    t("partRelations", undefined, "the relations"),
    ...(total > 0 ? [comments] : []),
  ];
  return (
    <SettingsNotice tone="warning" testId="ticket-detail-partial">
      <p className="m-0 font-semibold">{t("partialTitle", undefined, "This ticket is too large to show everything here.")}</p>
      <p className="m-0">
        {t("partialParts", { shown: joined(parts, and), omitted: joined(partial.omitted.map((name) => omitted[name] ?? name), and) }, "Shown: {shown}. Not shown: {omitted}.")}
      </p>
      <p className="m-0 mb-1.5 mt-1">{t("partialWhole", undefined, "See the whole ticket in a terminal:")}</p>
      <CommandRow command={`tix show ${ticketKey}`} />
    </SettingsNotice>
  );
}

function ErrorNotice({ error, code, ticketKey, onRetry }: { error: DetailError; code: string | undefined; ticketKey: string; onRetry: () => void }) {
  const t = useT();
  if (error === "detail_timeout")
    return (
      <SettingsNotice tone="warning" testId="ticket-detail-error-detail_timeout" onRetry={onRetry} retryTestId="ticket-detail-retry">
        <p className="m-0 font-semibold">{t("timeoutTitle", undefined, "Reading this ticket's details took longer than 10 s.")}</p>
        <p className="m-0">{t("tryAgain", undefined, "Try again.")}</p>
      </SettingsNotice>
    );
  return (
    <SettingsNotice tone="warning" testId={`ticket-detail-error-${error}`}>
      <p className="m-0 font-semibold">
        {error === "detail_too_large" ? t("tooLargeTitle", undefined, "This ticket is too large to show here.") : t("failedTitle", undefined, "This ticket's details could not be read.")}
        {code ? (
          <>
            {" "}
            (<code className="font-mono">{code}</code>)
          </>
        ) : null}
      </p>
      <p className="m-0 mb-1.5">{t("openInTerminal", undefined, "Open it in a terminal:")}</p>
      <CommandRow command={`tix show ${ticketKey}`} />
    </SettingsNotice>
  );
}

function Relations({ relations, search }: { relations: NonNullable<Sections["relations"]>; search: string }) {
  return (
    <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-[12px]">
      {relations.map(([direction, targets]) => (
        <div key={direction} className="contents">
          <dt className={`font-mono ${QUIET}`}>{direction}</dt>
          <dd className="m-0 flex flex-wrap gap-1.5 font-mono">
            {targets.map(({ key, url }) =>
              url !== undefined ? (
                locationKind(url) === "link" ? <ExternalLink key={key} href={url}>{key}</ExternalLink> : <span key={key}>{key}</span>
              ) : TICKET_KEY.test(key) ? (
                <Link key={key} href={ticketHref(key, search)} className={LINK}>
                  {key}
                </Link>
              ) : (
                <span key={key} className={QUIET}>
                  {key}
                </span>
              ),
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const minute = (instant: string): string => instant.slice(0, 16).replace("T", " ");

function Comments({ comments }: { comments: Comment[] }) {
  const t = useT();
  const Markdown = useUiPrimitive(UI_PRIMITIVE_KEYS.markdownContent);
  return (
    <ol className="m-0 flex list-none flex-col gap-2 p-0">
      {comments.map((comment) => (
        <li key={comment.id} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] p-2.5">
          <div className={`flex flex-wrap items-center gap-1.5 text-[11px] ${QUIET}`}>
            <span className="font-semibold text-[var(--text-primary)]">{comment.author}</span>
            <time className="tabular-nums" dateTime={comment.created}>
              {minute(comment.created)}
            </time>
            {comment.themes.map((theme) => (
              <Chip key={theme}>{theme}</Chip>
            ))}
          </div>
          <div className="mt-1 text-sm text-[var(--text-primary)]">
            <Markdown content={comment.body} />
          </div>
          {comment.shortened ? <p className={`m-0 mt-1 text-[12px] ${QUIET}`}>{t("commentShortened", undefined, "Comment shortened here.")}</p> : null}
        </li>
      ))}
    </ol>
  );
}

function History({ events, board }: { events: HistoryEvent[]; board: LoadedBoard }) {
  const t = useT();
  const text = (value: unknown): string => (typeof value === "string" ? value : "");
  const state = (value: unknown) => stateLabel(board.workflow, currentName(board.formerNames, "status", text(value)));
  const said = ({ op, fields }: HistoryEvent): string => {
    switch (op) {
      case "create":
        return t("eventCreate", { state: state(fields.status) }, "created in {state}");
      case "move":
        return t("eventMove", { from: state(fields.from), to: state(fields.to) }, "moved {from} → {to}");
      case "assign":
        return text(fields.assignee) ? t("eventAssign", { person: text(fields.assignee) }, "assigned {person}") : t("eventUnassign", undefined, "removed the assignee");
      case "edit":
        return t("eventEdit", { fields: Array.isArray(fields.fields) ? fields.fields.join(", ") : "" }, "edited {fields}");
      default: {
        const target = ["rel", "key", "change", "pr", "commit"].map((name) => text(fields[name])).filter(Boolean).join(" ");
        if (op === "link") return t("eventLink", { target }, "linked {target}");
        if (op === "unlink") return t("eventUnlink", { target }, "unlinked {target}");
        return op;
      }
    }
  };
  return (
    <ol className={LIST}>
      {events.toReversed().map((event) => (
        <li key={event.id} className="flex gap-2">
          <time className={`shrink-0 tabular-nums ${QUIET}`} dateTime={event.ts}>
            {minute(event.ts)}
          </time>
          <span className="min-w-0 break-words text-[var(--text-primary)]">
            {event.actor} {said(event)}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Body({ sections, partial, card, board, search, cwd, loading }: { sections: Sections; partial: PartialDetail | undefined; card: Card; board: LoadedBoard; search: string; cwd: string; loading: boolean }) {
  const t = useT();
  const host = useAppHost();
  const Markdown = useUiPrimitive(UI_PRIMITIVE_KEYS.markdownContent);
  const { description, relations, changes, prs, commits, attachments, comments, history } = sections;
  const number = (value: number) => value.toLocaleString(host.i18n.language());
  return (
    <>
      {description ? (
        <Section title={t("description", undefined, "Description")} testId="ticket-description">
          <div className="text-sm text-[var(--text-primary)]">
            <Markdown content={description} />
          </div>
          {partial?.description ? (
            <p className={`m-0 mt-2 border-t border-dashed border-[var(--border-secondary)] pt-2 text-[12px] ${QUIET}`} data-testid="ticket-description-shortened">
              {t("descriptionShortened", { shown: number(partial.description.shown), total: number(partial.description.total) }, "Description shortened here: first {shown} of {total} characters.")}
            </p>
          ) : null}
        </Section>
      ) : null}
      {relations?.length ? (
        <Section title={t("relations", undefined, "Relations")} testId="ticket-relations">
          <Relations relations={relations} search={search} />
        </Section>
      ) : null}
      {changes?.length ? (
        <Section title={t("changes", undefined, "OpenSpec changes")} count={changes.length} testId="ticket-changes">
          <ul className={LIST}>
            {changes.map(({ change }) => (
              <li key={change}>
                <button type="button" className={`${LINK} font-mono`} onClick={() => host.navigateDashboard(folderRouteHref(cwd, "openspec"))}>
                  {change}
                </button>
                <span className={`ml-1 ${QUIET}`}>{t("opensOpenSpec", undefined, "opens the OpenSpec board")}</span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {prs?.length || commits?.length ? (
        <Section title={t("prsAndCommits", undefined, "Pull requests and commits")} testId="ticket-prs">
          <ul className={LIST}>
            {prs?.map((url) => (
              <li key={url}>
                <Location location={url} />
              </li>
            ))}
            {commits?.map(({ commit, url }) => (
              <li key={commit} className="flex flex-wrap items-center gap-1">
                <span className={`font-mono ${QUIET}`}>{commit.slice(0, 12)}</span>
                <Location location={url} />
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {attachments?.length ? (
        <Section title={t("attachments", undefined, "Attachments")} count={attachments.length} testId="ticket-attachments">
          <ul className={LIST}>
            {attachments.map(({ id, file, type, size, location }) => (
              <li key={id} className="flex min-w-0 flex-col">
                <span className="text-[var(--text-primary)]">
                  {file} <span className={QUIET}>{[type, size === null ? "" : `${Math.max(1, Math.round(size / 1024))} KB`].filter(Boolean).map((part) => `· ${part}`).join(" ")}</span>
                </span>
                <Location location={location} />
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      <Section title={t("commentsTitle", undefined, "Comments")} count={partial?.comments.total ?? comments?.length ?? card.commentCount} testId="ticket-comments">
        {partial && partial.comments.shown < partial.comments.total ? (
          <p className={`m-0 mb-2 text-[12px] ${QUIET}`} data-testid="ticket-comments-latest">
            {t("latestComments", { shown: partial.comments.shown, total: partial.comments.total }, "Latest {shown} of {total} comments.")}
          </p>
        ) : null}
        {comments ? <Comments comments={comments} /> : null}
        {!comments && !loading && card.commentCount > 0 ? <CommandRow command={`tix show ${card.key}`} /> : null}
      </Section>
      {history?.length ? (
        <Section title={t("history", undefined, "History")} count={history.length} testId="ticket-history">
          <History events={history} board={board} />
        </Section>
      ) : null}
    </>
  );
}

/** The ticket's details, read again when `changed` gets a new value; what is shown stays until the answer is there. */
function useTicket(cwd: string, ticketKey: string, changed: unknown): { answer: Answer<TicketResponse> | null; retry: () => void } {
  const host = useAppHost();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ key: string; answer: Answer<TicketResponse> } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new `changed` or `attempt` asks again.
  useEffect(() => {
    let current = true;
    void getTicket(fetcherOf(host), cwd, ticketKey).then((answer) => {
      if (current) setState({ key: ticketKey, answer });
    });
    return () => {
      current = false;
    };
  }, [host, cwd, ticketKey, changed, attempt]);
  return { answer: state?.key === ticketKey ? state.answer : null, retry: useCallback(() => setAttempt((n) => n + 1), []) };
}

/** Why there is less than the ticket's details. */
function Problem({ answer, ticketKey, onRetry }: { answer: Answer<TicketResponse>; ticketKey: string; onRetry: () => void }) {
  const t = useT();
  const { status, body } = answer;
  if (status === 200) return body?.detailError && !body.partial ? <ErrorNotice error={body.detailError} code={body.detailCode} ticketKey={ticketKey} onRetry={onRetry} /> : null;
  if (status === 503)
    return (
      <SettingsNotice tone="info" testId="ticket-detail-busy" onRetry={onRetry} retryTestId="ticket-detail-retry">
        <p className="m-0 font-semibold">{t("busyTitle", undefined, "The dashboard is busy reading other tickets.")}</p>
        <p className="m-0">{t("busyHint", undefined, "The fields above come from the board. Retry to load comments and history.")}</p>
      </SettingsNotice>
    );
  return (
    <SettingsNotice tone="warning" testId="ticket-detail-unavailable" onRetry={onRetry} retryTestId="ticket-detail-retry">
      <p className="m-0 font-semibold">{t("failedTitle", undefined, "This ticket's details could not be read.")}</p>
    </SettingsNotice>
  );
}

/** A key without a detail: its files cannot be read, or there is no such ticket. */
function Absent({ ticketKey, message }: { ticketKey: string; message: string | undefined }) {
  const t = useT();
  if (message === undefined)
    return (
      <SettingsNotice tone="info" testId="ticket-unknown">
        <p className="m-0">{t("unknownTicket", { key: ticketKey }, "This folder has no ticket {key}.")}</p>
      </SettingsNotice>
    );
  return (
    <SettingsNotice tone="error" testId="ticket-unreadable" remedies={[{ icon: mdiConsoleLine, content: t("runValidate", undefined, "Run `tix validate` in a terminal to see every problem.") }]}>
      <p className="m-0 font-semibold">{t("couldNotBeRead", { key: ticketKey }, "{key} could not be read.")}</p>
      <p className="m-0">{message}</p>
    </SettingsNotice>
  );
}

function PanelHeader({ ticketKey, title, card, board, search }: { ticketKey: string; title: string; card: Card | undefined; board: LoadedBoard; search: string }) {
  const t = useT();
  const heading = useRef<HTMLHeadingElement | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the panel of another ticket takes the focus again.
  useEffect(() => heading.current?.focus(), [ticketKey]);
  return (
    <div className="flex items-start gap-2 border-b border-[var(--border-primary)] px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[12px] font-semibold text-[var(--text-secondary)]">{ticketKey}</span>
          {card ? <StatusPill workflow={board.workflow} state={currentName(board.formerNames, "status", card.status)} testId="ticket-detail-status" /> : null}
        </div>
        <h2 id="ticket-detail-title" ref={heading} tabIndex={-1} className="m-0 mt-1 break-words text-lg font-semibold text-[var(--text-primary)] outline-none">
          {title}
        </h2>
      </div>
      <Link
        href={search ? `/?${search}` : "/"}
        aria-label={t("closeDetail", undefined, "Close ticket detail")}
        data-testid="ticket-detail-close"
        className="focus-ring inline-flex size-11 shrink-0 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] sm:size-8"
      >
        <Icon path={mdiClose} size={0.7} aria-hidden="true" />
      </Link>
    </div>
  );
}

export function DetailPanel({ ticketKey, board, search, cwd, changed }: { ticketKey: string; board: LoadedBoard; search: string; cwd: string; changed: unknown }) {
  const t = useT();
  const { answer, retry } = useTicket(cwd, ticketKey, changed);
  const absent = answer?.status === 404;
  const unreadable = answer?.error?.code === "unreadable_ticket";
  const card = absent ? undefined : (answer?.body?.card ?? board.cards.find((c) => c.key === ticketKey));
  const partial = answer?.body?.partial;
  const noCard = unreadable ? t("unreadableTitle", undefined, "Ticket could not be read") : absent ? t("unknownTitle", undefined, "No such ticket") : t("loading", undefined, "Loading…");
  return (
    <aside
      aria-labelledby="ticket-detail-title"
      data-testid="ticket-detail"
      className="flex min-h-0 w-[480px] shrink-0 flex-col border-l border-[var(--border-primary)] bg-[var(--bg-secondary)] max-[900px]:absolute max-[900px]:inset-0 max-[900px]:z-10 max-[900px]:w-auto max-[900px]:border-l-0"
    >
      <PanelHeader ticketKey={ticketKey} title={card?.title ?? noCard} card={card} board={board} search={search} />
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-3" aria-busy={answer === null}>
        {absent ? <Absent ticketKey={ticketKey} message={unreadable ? (answer.error?.message ?? "") : undefined} /> : null}
        {partial ? <PartialNotice partial={partial} ticketKey={ticketKey} /> : null}
        {card ? <Fields card={card} priorities={board.priorities} search={search} /> : null}
        {answer && !absent ? <Problem answer={answer} ticketKey={ticketKey} onRetry={retry} /> : null}
        {card ? <Body sections={sectionsOf(answer?.body?.show)} partial={partial} card={card} board={board} search={search} cwd={cwd} loading={answer === null} /> : null}
      </div>
    </aside>
  );
}
