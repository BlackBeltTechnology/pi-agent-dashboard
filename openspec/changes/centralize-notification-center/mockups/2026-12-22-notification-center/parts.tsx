// Current = the shipped surfaces. Proposed = the shipped sidebar and `QuestionPanel`; only the control and the three
// new sections are drawn here (they do not exist yet), with the shipped tokens.
import { ServerSelector } from "@app/components/connectivity/ServerSelector.tsx";
import { HEADER_ICON_BTN, HEADER_ICON_SIZE } from "@app/components/primitives/header-icon-button.ts";
import { NotificationStackHost } from "@app/components/primitives/NotificationStackHost.tsx";
import { QuestionPanel } from "@app/components/questions/QuestionPanel.tsx";
import { SudoCredentialHost } from "@app/components/SudoCredentialDialog.tsx";
import { RestoreTab } from "@app/components/split/RestoreTab.tsx";
import { EmbedExit } from "@app/components/shell/EmbedExit.tsx";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { WorktreeInitStack } from "@app/components/worktree/WorktreeInitStack.tsx";
import { initStore } from "@app/lib/git/worktree-init-store.ts";
import { I18nProvider } from "@app/lib/i18n/i18n.tsx";
import { setQuestions } from "@app/lib/questions/question-store.ts";
import { deriveReviewEntries } from "@app/lib/questions/review-entries.ts";
import { notificationStack } from "@app/lib/state/notification-stack.ts";
import { setSudoCredentialCache } from "@app/lib/state/sudo-credential-bus.ts";
import { formatRelativeTime } from "@app/lib/util/format.ts";
import { FirstRunLanding, FullSite } from "@locate/full-site.tsx";
import { mdiAlertCircleOutline, mdiAlertOutline, mdiArrowUpBold, mdiBellOutline, mdiCheck, mdiCommentQuestion, mdiInformationOutline, mdiKeyVariant, mdiLoading, mdiRadioboxMarked } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix } from "mock-site/kit";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { ACCESS, DASH, FAILED_RUN, type HistoryEntry, QUESTIONS, RECENT, RUNS, SESSIONS, type Severity, SHOP } from "./data.ts";

const noop = () => {};
const PINNED = [DASH, SHOP];
/** The fixture has no hook state; the trust banner is not part of this review. */
const CSS_BASE = '[data-testid^="folder-banner-retrust-"]{display:none !important}';
const SELECTOR = <ServerSelector servers={[]} currentHost="localhost" currentPort={8000} connected onSwitch={noop} />;
/** Shipped `PiUpdateBadge` classes; the component itself asks the server for the count. */
const UPDATE = <button type="button" data-testid="pi-update-badge" className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/20 px-2 py-0.5 text-[10px] font-medium text-[var(--accent-primary)]"><Icon path={mdiArrowUpBold} size={0.45} /><span>1</span></button>;
/** What else can sit in row 1: `update` = one update; `worst` = the spec's worst case (update, offline, remote access failed, a waiting device). */
export type Crowd = "update" | "worst";
const chip = (crowd?: Crowd) => !crowd ? SELECTOR : <div className="flex items-center gap-1">{UPDATE}{crowd === "update" ? SELECTOR : <ServerSelector servers={[]} currentHost="localhost" currentPort={8000} connected={false} remoteAccess={{ tone: "failed", state: "failed", pending: 1 }} onSwitch={noop} />}</div>;

export interface State { q?: boolean; r?: boolean; runs?: boolean; access?: boolean; recent?: boolean; seen?: boolean }
export const ALL: State = { q: true, r: true, runs: true, access: true, recent: true };
const REVIEWS = deriveReviewEntries(SESSIONS, { questionSessionIds: new Set(["s-bump"]), retrySessionIds: new Set() });
const BY_ID = new Map(SESSIONS.map((s) => [s.id, s]));

function Site({ width, header, children, main }: { width: number; header: ReactNode; children?: ReactNode; main?: ReactNode }) {
  const hook = useMemo(() => memoryLocation({ path: "/" }).hook, []);
  const listProps = useMemo(() => ({ headerExtra: header, collapsedGroups: [SHOP] }) as never, [header]);
  return (
    <Router hook={hook}>
      <FullSite main={main} pinned={PINNED} sessions={SESSIONS} sidebarWidth={width} listProps={listProps} css={CSS_BASE} />
      {children}
    </Router>
  );
}

/** One toast on screen in both panes, held open so it can be reviewed. */
function useToastOnScreen() {
  useMemo(() => { notificationStack.push({ owner: "mock", key: "t", variant: "error", text: RECENT[0]?.text ?? "", detail: RECENT[0]?.detail, durationMs: 0, onDismiss: noop }); }, []);
}

/** Today: four places. Every surface is the shipped component on its own store. */
export function Today({ width = 340, height = 720 }: { width?: number; height?: number }) {
  useToastOnScreen();
  useMemo(() => {
    setQuestions(QUESTIONS);
    initStore.seed(RUNS as never);
    initStore.markFailed(FAILED_RUN.cwd, FAILED_RUN.code, FAILED_RUN.message, FAILED_RUN.stderr);
    setSudoCredentialCache(ACCESS.sessionId, ACCESS.expiresAt);
  }, []);
  return (
    <div style={{ height }}>
      <Site width={width} header={SELECTOR}>
        <I18nProvider>
          <NotificationStackHost />
          <WorktreeInitStack />
          <SudoCredentialHost send={noop as never} connected sessionLabel={() => ACCESS.name} />
        </I18nProvider>
      </Site>
    </div>
  );
}

const seg = "inline-flex items-center justify-center gap-0.5 px-1.5";
/** The control: a plain bell at rest; one bordered pill once something waits. */
export function Bell({ state, open, onClick, phone, ref }: { state: State; open?: boolean; onClick?: () => void; phone?: boolean; ref?: React.Ref<HTMLButtonElement> }) {
  const unseen = state.recent && !state.seen;
  const name = ["Notifications", state.q && "1 open question", state.r && `${REVIEWS.length} to review`, state.runs && "setup running", state.access && "sudo password cached", unseen && `${RECENT.length} new`].filter(Boolean).join(", ");
  const quiet = !(state.q || state.r || state.runs || state.access);
  const bell = (
    <span className="relative inline-flex">
      <Icon path={mdiBellOutline} size={HEADER_ICON_SIZE} />
      {unseen && <span data-testid="bell-dot" className="absolute -right-0.5 -top-0.5 size-2 rounded-full border border-[var(--bg-secondary)] bg-[var(--status-error)]" />}
    </span>
  );
  const box = quiet ? `${HEADER_ICON_BTN}${phone ? " min-h-[44px] min-w-[44px]" : ""}`
    : `focus-ring inline-flex shrink-0 items-stretch overflow-hidden rounded-md border border-[var(--border-secondary)] text-[10px] leading-none tabular-nums text-[var(--text-secondary)] hover:text-[var(--text-primary)] ${phone ? "min-h-[44px]" : "h-7"}`;
  return (
    <button ref={ref} type="button" data-testid="question-pill" aria-label={name} title={name} aria-expanded={open} onClick={onClick} className={box}>
      {quiet ? bell : <>
        <span className={seg}>{bell}</span>
        {state.q && <span className={`${seg} bg-[var(--tint-purple-bg)] text-[var(--tint-purple-fg)]`}><Icon path={mdiCommentQuestion} size={0.5} className="text-[var(--status-needs-you)]" />1</span>}
        {state.r && <span className={`${seg} text-[var(--text-primary)]`} style={{ backgroundColor: "color-mix(in srgb, var(--status-unread) 10%, var(--bg-tertiary))" }}><Icon path={mdiRadioboxMarked} size={0.5} className="text-[var(--status-unread)]" />{REVIEWS.length}</span>}
        {(state.runs || state.access) && <span className={`${seg} gap-1`}>
          {state.runs && <Icon path={mdiLoading} size={0.55} className="animate-spin motion-reduce:animate-none" />}
          {state.access && <Icon path={mdiKeyVariant} size={0.55} className="text-[var(--severity-warning-fg)]" />}
        </span>}
      </>}
    </button>
  );
}

/** Variant B: one 28 px bell with one number (questions + reviews). Setup and key stand beside it, or below it in the rail. */
export function CompactBell({ state, open, onClick, phone, rail, ref }: { state: State; open?: boolean; onClick?: () => void; phone?: boolean; rail?: boolean; ref?: React.Ref<HTMLButtonElement> }) {
  const unseen = state.recent && !state.seen;
  const count = (state.q ? 1 : 0) + (state.r ? REVIEWS.length : 0);
  const name = ["Notifications", state.q && "1 open question", state.r && `${REVIEWS.length} to review`, state.runs && "setup running", state.access && "sudo password cached", unseen && `${RECENT.length} new`].filter(Boolean).join(", ");
  return (
    <button ref={ref} type="button" data-testid="question-pill" aria-label={name} title={name} aria-expanded={open} onClick={onClick}
      className={`focus-ring inline-flex shrink-0 items-center justify-center gap-1 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] aria-expanded:bg-[var(--bg-hover)] ${rail ? "w-[34px] flex-col py-1.5" : phone ? "min-h-[44px] min-w-[44px]" : "h-7 min-w-7"}`}>
      <span className="relative inline-flex size-7 items-center justify-center">
        <Icon path={mdiBellOutline} size={HEADER_ICON_SIZE} />
        {count > 0 && <span className={`absolute right-0 top-0 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full border px-0.5 text-[10px] font-semibold leading-none tabular-nums ${state.q ? "border-[var(--status-needs-you)] bg-[var(--tint-purple-bg)] text-[var(--tint-purple-fg)]" : "border-[var(--status-unread)] bg-[var(--bg-tertiary)] text-[var(--text-primary)]"}`} style={{ backgroundColor: state.q ? "color-mix(in srgb, var(--status-needs-you) 18%, var(--bg-secondary))" : undefined }}>{count}</span>}
        {unseen && <span data-testid="bell-dot" className={`absolute size-2 rounded-full border border-[var(--bg-secondary)] bg-[var(--status-error)] ${count > 0 ? "bottom-0.5 right-0.5" : "right-0.5 top-0.5"}`} />}
      </span>
      {state.runs && <Icon path={mdiLoading} size={0.55} className="animate-spin motion-reduce:animate-none" />}
      {state.access && <Icon path={mdiKeyVariant} size={0.55} className="text-[var(--severity-warning-fg)]" />}
    </button>
  );
}

const heading = "px-3 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wide text-[var(--text-tertiary)]";
const row = "flex w-full flex-col gap-0.5 rounded px-2 py-1.5 bg-[var(--bg-tertiary)]";
const action = "focus-ring shrink-0 rounded border border-[var(--border-secondary)] px-2 text-[11px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]";
const base = (p: string) => p.split("/").pop();
const LOOK: Record<Severity, { icon: string; word: string; cls: string }> = {
  error: { icon: mdiAlertCircleOutline, word: "Error", cls: "text-[var(--severity-error-fg)]" },
  warning: { icon: mdiAlertOutline, word: "Warning", cls: "text-[var(--severity-warning-fg)]" },
  success: { icon: mdiCheck, word: "Done", cls: "text-[var(--severity-success-fg)]" },
  info: { icon: mdiInformationOutline, word: "Info", cls: "text-[var(--severity-info-fg)]" },
};

function Section({ title, children, extra }: { title: string; children: ReactNode; extra?: ReactNode }) {
  return <section aria-label={title}><div className="flex items-center pr-2"><h2 className={`flex-1 ${heading}`}>{title}</h2>{extra}</div><ul className="m-0 flex list-none flex-col gap-1 px-2 pb-2">{children}</ul></section>;
}
const Title = ({ children, side }: { children: ReactNode; side: ReactNode }) => <span className="flex items-center gap-1.5"><span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-[var(--text-primary)]">{children}</span><span className="shrink-0 text-[11px] tabular-nums text-[var(--text-secondary)]">{side}</span></span>;

function InProgress({ btn }: { btn: string }) {
  return (
    <Section title="In progress · 2 running, 1 failed">
      <li className={row}>
        <Title side={<span className="inline-flex items-center gap-0.5 text-[var(--severity-error-fg)]"><Icon path={mdiAlertCircleOutline} size={0.5} />Setup failed</span>}>{base(FAILED_RUN.cwd)}</Title>
        <span className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]"><span className="min-w-0 flex-1">{FAILED_RUN.message}</span><button type="button" className={`${action} ${btn}`}>Dismiss</button></span>
      </li>
      {RUNS.map((r) => (
        <li key={r.cwd} className={row}>
          <Title side={<span className="inline-flex items-center gap-0.5"><Icon path={mdiLoading} size={0.45} className="animate-spin motion-reduce:animate-none" />{Math.round((Date.now() - r.startedAt) / 1000)}s</span>}>{base(r.cwd)}</Title>
          <span className="truncate font-mono text-[11px] text-[var(--text-secondary)]">{r.lastLine}</span>
        </li>
      ))}
    </Section>
  );
}
function Access({ btn }: { btn: string }) {
  const until = new Date(ACCESS.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return (
    <Section title="Active access · 1">
      <li className={row}>
        <Title side={`until ${until}`}>{ACCESS.name}</Title>
        <span className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]"><Icon path={mdiKeyVariant} size={0.55} className="shrink-0 text-[var(--severity-warning-fg)]" /><span className="min-w-0 flex-1">Sudo password is remembered</span><button type="button" data-testid="sudo-credential-forget" className={`${action} ${btn}`}>Forget</button></span>
      </li>
    </Section>
  );
}
function RecentRow({ e }: { e: HistoryEntry }) {
  const l = LOOK[e.variant];
  return (
    <li className="flex items-start gap-2 px-2 py-1 text-[12px]">
      <span role="img" aria-label={l.word} title={l.word} className={`mt-px shrink-0 ${l.cls}`}><Icon path={l.icon} size={0.6} /></span>
      <span className="min-w-0 flex-1 text-[var(--text-primary)]">{e.text}{e.detail && <span className="block text-[11px] text-[var(--text-secondary)]">{e.detail}</span>}</span>
      <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-secondary)]">{formatRelativeTime(Date.now() - e.at)} ago</span>
    </li>
  );
}

/** The shipped `QuestionPanel` with the new sections placed in its scroll area. */
function Center({ state, anchor, phone, rings, bellRef }: { state: State; anchor: HTMLElement | null; phone?: boolean; rings?: string; bellRef: React.RefObject<HTMLButtonElement | null> }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setSlot(document.querySelector<HTMLElement>('[data-testid="question-scroll"]')); }, []);
  const btn = phone ? "min-h-[44px]" : "min-h-6";
  const ring = (n: string, tip: string, node: ReactNode) => (rings ? <Fix n={`${rings}${n}`} tip={tip} block>{node}</Fix> : node);
  const nothing = !(state.q || state.r || state.runs || state.access || state.recent);
  return (
    <>
      <QuestionPanel rows={state.q ? QUESTIONS : []} reviews={state.r ? REVIEWS : []} sessionById={BY_ID} anchor={anchor} mobile={!!phone} panelId="center" onActivate={noop} onOpenReview={noop} onClose={noop} pillRef={bellRef} />
      {slot && createPortal(<>
        {nothing && <p className="px-3 py-4 text-[12px] text-[var(--text-secondary)]">Nothing new</p>}
        {state.runs && ring("a", "Was the bottom-right card", <InProgress btn={btn} />)}
        {state.access && ring("b", "Was the bottom-left chip", <Access btn={btn} />)}
        {state.recent && ring("c", "Past toasts, kept until tab closes", <Section title={`Recent · ${RECENT.length}`} extra={<button type="button" className={`focus-ring rounded px-1 text-[11px] text-[var(--text-secondary)] underline underline-offset-2 hover:text-[var(--text-primary)] ${btn}`}>Clear all</button>}>{RECENT.map((e) => <RecentRow key={e.id} e={e} />)}</Section>)}
      </>, slot)}
    </>
  );
}

/** Bell plus panel; clicking toggles, as in the app. */
function Control({ state, start = false, phone, rings, bellRing, compact, rail, anchorSel = '[data-testid="header-app-bar"]' }: { state: State; start?: boolean; phone?: boolean; rings?: string; bellRing?: string; compact?: boolean; rail?: boolean; anchorSel?: string }) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [seen, setSeen] = useState(false);
  const bell = useRef<HTMLButtonElement>(null);
  const show = () => { setAnchor(document.querySelector<HTMLElement>(anchorSel)); setOpen((o) => !o); setSeen(true); };
  useEffect(() => { if (start) { const t = setTimeout(show, 300); return () => clearTimeout(t); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = { ...state, seen: seen || state.seen };
  const node = compact ? <CompactBell ref={bell} state={shown} open={open} onClick={show} phone={phone} rail={rail} /> : <Bell ref={bell} state={shown} open={open} onClick={show} phone={phone} />;
  return <>{bellRing ? <Fix n={bellRing} tip="Always here, one place for all">{node}</Fix> : node}{open && <Center state={state} anchor={anchor} phone={phone} rings={rings} bellRef={bell} />}</>;
}

export function Proposed({ width = 340, height = 720, state = ALL, start, phone, rings, bellRing, compact, crowd, toast = false }: { width?: number; height?: number; state?: State; start?: boolean; phone?: boolean; rings?: string; bellRing?: string; compact?: boolean; crowd?: Crowd; toast?: boolean }) {
  useMemo(() => setQuestions([]), []);
  useMemo(() => { if (toast) notificationStack.push({ owner: "mock", key: "t", variant: "error", text: RECENT[0]?.text ?? "", detail: RECENT[0]?.detail, durationMs: 0, onDismiss: noop }); }, [toast]);
  const header = useMemo(() => <><Control state={state} start={start} phone={phone} rings={rings} bellRing={bellRing} compact={compact} />{chip(crowd)}</>, [state, start, phone, rings, bellRing, compact, crowd]);
  // The shipped control reads unread sessions itself; the proposed one replaces it.
  return (
    <div style={{ height }}>
      <style>{'[data-testid="header-app-bar"] [data-testid="question-pill"]:not([aria-label^="Notifications"]){display:none !important}'}</style>
      <Site width={width} header={header}>{toast && <NotificationStackHost />}</Site>
    </div>
  );
}

/** Real header rows at one width, one per state, to see and measure wrapping. */
export function HeaderAt({ width, state, n, tip, compact, crowd }: { width: number; state: State; n: string; tip: string; compact?: boolean; crowd?: Crowd }) {
  return (
    <figure className="m-0 flex flex-col gap-1">
      <figcaption className="text-[11px] text-[var(--text-secondary)]">{width} px · {tip}</figcaption>
      <div data-measure={`${width}-${n}`} style={{ width, height: 74, overflow: "hidden" }}><Proposed width={width} height={74} state={state} compact={compact} crowd={crowd} /></div>
    </figure>
  );
}

/** Sidebar collapsed (bell on top of the rail) or embedded (bell in the shipped "Open full dashboard" bar). */
export function NoSidebar({ embed, ring, height = 460 }: { embed?: boolean; ring: string; height?: number }) {
  const hook = useMemo(() => memoryLocation({ path: "/" }).hook, []);
  const control = <Control compact rail={!embed} state={{ q: true, access: true, recent: true }} bellRing={ring} anchorSel="#edge-anchor" />;
  return (
    <Router hook={hook}><ThemeProvider><I18nProvider>
      <div style={{ height }} className="relative flex bg-[var(--bg-primary)] text-[var(--text-primary)]">
        {!embed && (
          <div className="flex w-[34px] shrink-0 flex-col items-center border-r border-[var(--border-primary)] bg-[var(--bg-secondary)]">
            {control}
            <div className="flex min-h-0 flex-1 [&>button]:h-full"><RestoreTab side="left" label="Sessions" chevron="›" onClick={noop} title="Expand sidebar" data-testid="sidebar-expand" /></div>
          </div>
        )}
        <div id="edge-anchor" className={`absolute w-80 ${embed ? "right-2 top-9" : "left-10 top-2"}`} />
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {embed && <div className="flex items-center justify-end gap-2 border-b border-[var(--border-primary)] px-2 py-1">{control}<EmbedExit navigate={noop} /></div>}
          <FirstRunLanding />
        </div>
      </div>
    </I18nProvider></ThemeProvider></Router>
  );
}
