// The shell, toast stack and settings kit are the shipped ones. Only the Buzz parts are drawn here: they do not exist yet.
import { HEADER_ICON_BTN, HEADER_ICON_SIZE } from "@app/components/primitives/header-icon-button.ts";
import { NotificationStackHost } from "@app/components/primitives/NotificationStackHost.tsx";
import { I18nProvider } from "@app/lib/i18n/i18n.tsx";
import { notificationStack } from "@app/lib/state/notification-stack.ts";
import { DashboardPage } from "@locate/dashboard-page.tsx";
import { mdiAccountOutline, mdiArrowLeft, mdiAt, mdiBellOutline, mdiCheck, mdiClose, mdiCogOutline, mdiForumOutline, mdiLoading, mdiPencilOutline, mdiReply, mdiRobotOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { SelectField, SettingsActionError, SettingsCopyButton, SettingsFacts, SettingsGroup, SettingsItem, SettingsNotice, SettingsStatusPill, TextField, ToggleField } from "@rt/index.ts";
import { Fix } from "mock-site/kit";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { CHANNELS, ME, MEMBERS, type Member, MESSAGES, type Message, SESSIONS } from "./data.ts";

const noop = () => {};
const PRIMARY = "focus-ring inline-flex items-center justify-center gap-1.5 rounded-md bg-[var(--accent-solid)] px-3 min-h-[44px] sm:min-h-[36px] text-sm text-white font-semibold disabled:bg-[var(--bg-tertiary)] disabled:text-[var(--text-secondary)]";
const SECONDARY = "focus-ring inline-flex items-center justify-center gap-1.5 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-3 min-h-[44px] sm:min-h-[36px] text-sm text-[var(--text-primary)]";
const QUIET = "focus-ring inline-flex items-center gap-1 rounded-md px-2 min-h-[44px] sm:min-h-[32px] text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]";
const INPUT = "focus-ring w-full rounded border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-3 py-1.5 text-sm text-[var(--text-primary)]";
const Who = ({ agent }: { agent?: boolean }) => <span role="img" aria-label={agent ? "Dashboard" : "Person"} title={agent ? "Dashboard" : "Person"} className="shrink-0 text-[var(--text-secondary)]"><Icon path={agent ? mdiRobotOutline : mdiAccountOutline} size={0.65} /></span>;

export type Net = "online" | "offline";
const NetPill = ({ net }: { net: Net }) => net === "online" ? <SettingsStatusPill tone="success" status="online">Online</SettingsStatusPill> : <SettingsStatusPill tone="warning" status="offline" icon={mdiLoading} spinning>Reconnecting</SettingsStatusPill>;

// ── Message box ──────────────────────────────────────────────────────────────
type Phase = "write" | "sending" | "failed";
export function Composer({ reply, channel: fixed, outcome = "ok", onSent, onCancel, docked, start = "", startPhase = "write" }: { reply?: Message; channel?: string; outcome?: "ok" | "fail-once"; onSent?: (m: Message) => void; onCancel?: () => void; docked?: boolean; start?: string; startPhase?: Phase }) {
  const id = useId();
  const [text, setText] = useState(start);
  const [channel, setChannel] = useState(reply?.channel ?? fixed ?? CHANNELS[0]);
  const [phase, setPhase] = useState<Phase>(startPhase);
  const [picked, setPicked] = useState<Member[]>(reply ? MEMBERS.filter((m) => m.name === reply.from) : []);
  const [picking, setPicking] = useState(false);
  const tries = useRef(startPhase === "failed" ? 1 : 0);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (!docked) area.current?.focus(); }, [docked]);
  const over = text.length > 4000;
  const send = () => {
    setPhase("sending");
    setTimeout(() => {
      if (outcome === "fail-once" && tries.current++ === 0) return setPhase("failed");
      onSent?.({ id: `s${Date.now()}`, from: ME, agent: true, channel, at: "now", text, read: true, sent: true, to: picked.map((p) => p.name).join(", ") || undefined });
      setText(""); setPhase("write");
    }, 700);
  };
  return (
    <div data-testid="composer" className={docked ? "border-t border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3" : "rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3"}>
      <div className="flex flex-col gap-2">
        {!reply && !fixed && (
          <label className="flex flex-col gap-1 text-[12px] font-semibold text-[var(--text-primary)]">Channel
            <select value={channel} onChange={(e) => setChannel(e.target.value)} className={`${INPUT} min-h-[44px] font-normal sm:min-h-[36px]`}>{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select>
          </label>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[12px] text-[var(--text-secondary)]">Notify</span>
          {picked.map((p) => (
            <span key={p.id} className="inline-flex items-center gap-1 rounded-full border border-[var(--severity-info-border)] bg-[var(--severity-info-bg)] pl-2 text-[12px] font-semibold text-[var(--severity-info-fg)]">
              {p.name}
              <button type="button" aria-label={`Do not notify ${p.name}`} onClick={() => setPicked(picked.filter((x) => x.id !== p.id))} className="focus-ring inline-flex size-11 items-center justify-center rounded-full sm:size-6"><Icon path={mdiClose} size={0.5} /></button>
            </span>
          ))}
          <span className="relative">
            <button type="button" data-testid="pick-member" aria-expanded={picking} onClick={() => setPicking(!picking)} className={QUIET}><Icon path={mdiAt} size={0.6} />{picked.length ? "Add" : "Choose people"}</button>
            {picking && (
              <ul aria-label={`Members of ${channel}`} className="absolute left-0 top-full z-10 m-0 min-w-[240px] list-none rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1 shadow-lg">
                {MEMBERS.filter((m) => !picked.some((p) => p.id === m.id)).map((m) => (
                  <li key={m.id}><button type="button" data-testid={`member-${m.id}`} onClick={() => { setPicked([...picked, m]); setPicking(false); }} className="focus-ring flex w-full items-center gap-2 rounded px-2 min-h-[44px] text-left text-sm text-[var(--text-primary)] hover:bg-[var(--bg-hover)] sm:min-h-[36px]"><Who agent={m.agent} /><span className="flex-1">{m.name}</span><span className="font-mono text-[11px] text-[var(--text-secondary)]">{m.key}</span></button></li>
                ))}
              </ul>
            )}
          </span>
        </div>
        <label htmlFor={id} className={docked ? "sr-only" : "text-[12px] font-semibold text-[var(--text-primary)]"}>{reply ? `Reply to ${reply.from}` : "Message"}</label>
        <textarea ref={area} id={id} data-testid="message-text" rows={docked ? 2 : 3} value={text} onChange={(e) => setText(e.target.value)} disabled={phase === "sending"} aria-invalid={over} aria-describedby={phase === "failed" ? `${id}-err` : undefined} className={`${INPUT} resize-y`} />
        {over && <SettingsActionError id={`${id}-len`}>The message is {text.length - 4000} characters too long. The limit is 4000.</SettingsActionError>}
        {phase === "failed" && <SettingsActionError id={`${id}-err`} testId="send-failed">Not sent: Buzz cannot be reached. Your text is still here.</SettingsActionError>}
        <div className="flex flex-wrap items-center gap-2">
          <span data-testid="sent-as" className="min-w-0 flex-1 basis-full text-[12px] text-[var(--text-secondary)] sm:basis-40">Sent as <strong className="text-[var(--text-primary)]">{ME}</strong></span>
          <span className="ml-auto flex gap-2">{onCancel && <button type="button" onClick={onCancel} className={SECONDARY}>Cancel</button>}
          <button type="button" data-testid="send" disabled={!text.trim() || over || phase === "sending"} onClick={send} className={PRIMARY}>{phase === "sending" ? "Sending" : phase === "failed" ? "Retry" : reply ? "Send reply" : "Send message"}</button></span>
        </div>
      </div>
    </div>
  );
}

// ── Page A: inbox ────────────────────────────────────────────────────────────
function Row({ m, onRead, onReply, open, offline, children }: { offline?: boolean; m: Message; onRead: () => void; onReply: () => void; open: boolean; children?: ReactNode }) {
  return (
    <li data-testid={`msg-${m.sent ? "sent" : m.id}`} className={`rounded-xl border bg-[var(--bg-secondary)] p-3 ${m.read ? "border-[var(--border-subtle)]" : "border-[var(--border-secondary)]"}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${m.read ? "" : "bg-[var(--status-unread)]"}`} />
        {!m.read && <span className="sr-only">Unread</span>}
        <Who agent={m.agent} />
        <span className={`text-sm text-[var(--text-primary)] ${m.read ? "" : "font-semibold"}`}>{m.sent ? "You" : m.from}{m.sent && m.to ? ` to ${m.to}` : ""}</span>
        <span className="text-[12px] tabular-nums text-[var(--text-secondary)]">in {m.channel}, {m.at}{/^\d/.test(m.at) ? " ago" : ""}</span>
        {m.sent && <SettingsStatusPill tone="success" icon={mdiCheck}>Sent</SettingsStatusPill>}
      </div>
      <p className="m-0 mt-1 whitespace-pre-wrap break-words pl-4 text-sm text-[var(--text-primary)]">{m.text}</p>
      {!m.sent && !open && <div className="mt-1 flex flex-wrap gap-1 pl-2">
        <button type="button" data-testid={`reply-${m.id}`} onClick={onReply} disabled={offline} className={`${QUIET} disabled:opacity-60`}><Icon path={mdiReply} size={0.6} />Reply</button>
        {!m.read && <button type="button" data-testid={`read-${m.id}`} onClick={onRead} className={QUIET}><Icon path={mdiCheck} size={0.6} />Mark read</button>}
      </div>}
      {children && <div className="mt-2 sm:pl-4">{children}</div>}
    </li>
  );
}

function Head({ net, onBack, children }: { net: Net; onBack?: () => void; children?: ReactNode }) {
  return (
    <header className="flex items-center gap-2 border-b border-[var(--border-secondary)] px-2 py-2 sm:gap-3 sm:px-4">
      <button type="button" aria-label="Back" onClick={onBack} className="focus-ring inline-flex size-11 items-center justify-center rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] sm:size-8"><Icon path={mdiArrowLeft} size={0.75} /></button>
      <h1 className="m-0 min-w-0 truncate text-lg font-semibold">Team messages</h1>
      {/* On a phone the normal state gives its space to the title; a problem always shows. */}
      <span className={`shrink-0 ${net === "online" ? "max-sm:hidden" : ""}`}><NetPill net={net} /></span>
      <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">{children}<button type="button" aria-label="Team message settings" className="focus-ring inline-flex size-11 items-center justify-center rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] sm:size-9"><Icon path={mdiCogOutline} size={0.75} /></button></div>
    </header>
  );
}
const Chip = ({ on, onClick, children, id }: { on: boolean; onClick: () => void; children: ReactNode; id: string }) => <button type="button" data-testid={id} aria-pressed={on} onClick={onClick} className={`focus-ring inline-flex items-center gap-1 rounded-full border px-2.5 min-h-[44px] sm:min-h-[32px] text-xs font-semibold ${on ? "border-[var(--severity-info-border)] bg-[var(--severity-info-bg)] text-[var(--severity-info-fg)]" : "border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-secondary)]"}`}>{on && <Icon path={mdiCheck} size={0.5} />}{children}</button>;

export function Inbox({ net = "online", messages = MESSAGES, outcome, replyTo, draft, failed, skipped, compose: composeStart = false, onBack }: { net?: Net; messages?: Message[]; outcome?: "ok" | "fail-once"; replyTo?: string; draft?: string; failed?: boolean; skipped?: number; compose?: boolean; onBack?: () => void }) {
  const [list, setList] = useState(messages);
  const [view, setView] = useState<"unread" | "all">(messages.some((m) => !m.read) ? "unread" : "all");
  const [reply, setReply] = useState(replyTo);
  const [compose, setCompose] = useState(composeStart);
  // A row handled in this visit stays where it is, so nothing jumps away under the pointer.
  const [kept, setKept] = useState<string[]>([]);
  const unread = list.filter((m) => !m.read).length;
  const shown = view === "all" ? list : list.filter((m) => !m.read || kept.includes(m.id));
  const read = (id: string) => { setKept((k) => [...k, id]); setList((l) => l.map((m) => (m.id === id ? { ...m, read: true } : m))); };
  const sent = (after?: string) => (m: Message) => {
    setKept((k) => [...k, m.id, ...(after ? [after] : [])]);
    setList((l) => { const n = l.map((x) => (x.id === after ? { ...x, read: true } : x)); const i = after ? n.findIndex((x) => x.id === after) + 1 : 0; return [...n.slice(0, i), m, ...n.slice(i)]; });
    setReply(undefined); setCompose(false);
  };
  return (
    <div data-testid="team-messages" className="flex h-full min-h-0 flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]">
      <Head net={net} onBack={onBack}><button type="button" data-testid="new-message" aria-label="New message" disabled={net === "offline"} onClick={() => setCompose(true)} className={`${reply || compose ? SECONDARY : PRIMARY} max-sm:min-w-[44px]`}><Icon path={mdiPencilOutline} size={0.6} /><span className="max-sm:hidden">New message</span></button></Head>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-3 p-4">
          {net === "offline" && <SettingsNotice tone="warning">Buzz cannot be reached. New messages will show up once the connection is back. Sending is off until then.</SettingsNotice>}
          {compose && <Composer outcome={outcome} onSent={sent()} onCancel={() => setCompose(false)} />}
          {list.length > 0 && <div className="flex flex-wrap items-center gap-2">
            <Chip id="show-unread" on={view === "unread"} onClick={() => setView("unread")}>Unread {unread}</Chip>
            <Chip id="show-all" on={view === "all"} onClick={() => setView("all")}>All</Chip>
            {unread > 0 && <button type="button" data-testid="mark-all" onClick={() => { setKept(list.filter((m) => !m.read).map((m) => m.id)); setList(list.map((m) => ({ ...m, read: true }))); }} className={`${QUIET} ml-auto`}>Mark all read</button>}
          </div>}
          {list.length === 0 ? (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] p-4">
              <p className="m-0 text-sm font-semibold">No messages yet</p>
              <p className="m-0 mt-1 text-sm text-[var(--text-secondary)]">You see a message here when someone mentions {ME} in Buzz.</p>
            </div>
          ) : shown.length === 0 ? <p className="m-0 py-6 text-center text-sm text-[var(--text-secondary)]">Everything is read.</p> : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {shown.map((m) => <Row key={m.id} m={m} offline={net === "offline"} open={reply === m.id} onRead={() => read(m.id)} onReply={() => { setReply(m.id); setCompose(false); }}>
                {reply === m.id && <Composer reply={m} outcome={outcome} start={draft} startPhase={failed ? "failed" : "write"} onSent={sent(m.id)} onCancel={() => setReply(undefined)} />}
              </Row>)}
            </ul>
          )}
          {skipped && <p className="m-0 text-center text-[12px] text-[var(--text-secondary)]">{skipped} older messages were skipped. You can read them in Buzz.</p>}
        </div>
      </div>
    </div>
  );
}

// ── Page B: chat by channel ──────────────────────────────────────────────────
export function ChatView() {
  const [channel, setChannel] = useState(CHANNELS[0]);
  const [list, setList] = useState([...MESSAGES].reverse());
  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]">
      <Head net="online" />
      <div className="flex min-h-0 flex-1">
        <nav aria-label="Channels" className="w-48 shrink-0 border-r border-[var(--border-secondary)] p-2">
          {CHANNELS.map((c) => { const n = list.filter((m) => m.channel === c && !m.read).length; return (
            <button key={c} type="button" aria-current={c === channel} onClick={() => setChannel(c)} className={`focus-ring flex min-h-[36px] w-full items-center gap-2 rounded-md px-2 text-left text-sm ${c === channel ? "bg-[var(--bg-hover)] font-semibold" : "text-[var(--text-secondary)]"}`}><span className="flex-1">{c}</span>{n > 0 && <span className="text-[12px] tabular-nums">{n} unread</span>}</button>); })}
        </nav>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            <SettingsNotice tone="info">Only messages that mention {ME} are shown here. The rest of the conversation is in Buzz.</SettingsNotice>
            {list.filter((m) => m.channel === channel).map((m) => (
              <div key={m.id} className="flex gap-2"><Who agent={m.agent} /><div className="min-w-0"><p className="m-0 text-[12px] text-[var(--text-secondary)]"><strong className="text-sm text-[var(--text-primary)]">{m.sent ? "You" : m.from}</strong> {m.at}</p><p className="m-0 break-words text-sm">{m.text}</p></div></div>
            ))}
          </div>
          <Composer key={channel} channel={channel} docked onSent={(m) => setList((l) => [...l, m])} />
        </div>
      </div>
    </div>
  );
}

// ── Entry points ─────────────────────────────────────────────────────────────
const UNREAD = MESSAGES.filter((m) => !m.read);
/** Stand-in for the accepted bell of `centralize-notification-center`; only the message section is new. */
function BellEntry({ phone, ring, start }: { phone?: boolean; ring?: boolean; start?: boolean }) {
  const [open, setOpen] = useState(!!start);
  const [, go] = useLocation();
  const toPage = () => { setOpen(false); go("/buzz"); };
  const section = (
    <section aria-label="Team messages" data-testid="bell-messages">
      <div className="flex items-center pr-2"><h2 className="m-0 flex-1 px-3 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wide text-[var(--text-secondary)]">Team messages · {UNREAD.length}</h2></div>
      <ul className="m-0 flex list-none flex-col gap-1 px-2 pb-1">
        {UNREAD.slice(0, 2).map((m) => <li key={m.id}><button type="button" onClick={toPage} className="focus-ring flex min-h-[44px] w-full flex-col gap-0.5 rounded bg-[var(--bg-tertiary)] px-2 py-1.5 text-left hover:bg-[var(--bg-hover)]"><span className="flex w-full items-center gap-1.5"><Who agent={m.agent} /><span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-[var(--text-primary)]">{m.from}</span><span className="text-[11px] text-[var(--text-secondary)]">{m.at} ago</span></span><span className="w-full truncate text-[12px] text-[var(--text-secondary)]">{m.text}</span></button></li>)}
      </ul>
      <button type="button" data-testid="open-messages" onClick={toPage} className={`${QUIET} mx-2 mb-2`}>Open team messages</button>
    </section>
  );
  return (
    <>
      <button type="button" data-testid="bell" aria-label={`Notifications, ${UNREAD.length} unread team messages`} aria-expanded={open} onClick={() => setOpen(!open)} className={`${HEADER_ICON_BTN}${phone ? " min-h-[44px] min-w-[44px]" : ""}`}>
        <span className="relative inline-flex"><Icon path={mdiBellOutline} size={HEADER_ICON_SIZE} /><span className="absolute -right-0.5 -top-0.5 size-2 rounded-full border border-[var(--bg-secondary)] bg-[var(--status-unread)]" /></span>
      </button>
      {open && <div role="dialog" aria-label="Notifications" data-testid="bell-panel" className={phone ? "fixed inset-x-0 bottom-0 z-30 rounded-t-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] pb-4 text-left" : "absolute inset-x-1 top-full z-30 mt-1 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] text-left shadow-lg"}>{ring ? <Fix n={1} tip="One more section, same bell" block>{section}</Fix> : section}</div>}
    </>
  );
}
function IconEntry() {
  const [, go] = useLocation();
  return <>
    <Fix n={2} tip="Second icon with its own count"><button type="button" aria-label={`Team messages, ${UNREAD.length} unread`} onClick={() => go("/buzz")} className={`${HEADER_ICON_BTN} relative`}><Icon path={mdiForumOutline} size={HEADER_ICON_SIZE} /><span className="absolute -right-0.5 -top-0.5 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full border border-[var(--status-unread)] bg-[var(--bg-tertiary)] px-0.5 text-[10px] font-semibold leading-none text-[var(--text-primary)]">{UNREAD.length}</span></button></Fix>
    <button type="button" aria-label="Notifications" className={HEADER_ICON_BTN}><Icon path={mdiBellOutline} size={HEADER_ICON_SIZE} /></button>
  </>;
}
function RoutedInbox({ outcome }: { outcome?: "ok" | "fail-once" }) { const [, go] = useLocation(); return <div data-testid="buzz-page" className="h-full min-h-0"><Inbox outcome={outcome} onBack={() => go("/")} /></div>; }

export function Site({ entry = "bell", phone, height = 640, ring, start, path, page, toast }: { entry?: "bell" | "icon"; phone?: boolean; height?: number; ring?: boolean; start?: boolean; path?: string; page?: ReactNode; toast?: "one" | "many" }) {
  useMemo(() => {
    if (!toast) return;
    notificationStack.push(toast === "one"
      ? { owner: "mock", key: "one", variant: "info", text: "botond-dashboard in dashboards", detail: "The nightly run on develop failed again in the push tests. Can your…", action: { label: "Open", onClick: noop }, durationMs: 0, onDismiss: noop } as never
      : { owner: "mock", key: "many", variant: "info", text: "20 new team messages", detail: "Received while this dashboard was offline", action: { label: "Open", onClick: noop }, durationMs: 0, onDismiss: noop } as never);
  }, [toast]);
  return (
    <div style={{ height }}>
      <I18nProvider>
        <DashboardPage sessions={SESSIONS} part={null} phone={phone} path={path} sidebarHeader={entry === "bell" ? <BellEntry phone={phone} ring={ring} start={start} /> : <IconEntry />} overlay={{ path: "/buzz", part: page ?? <RoutedInbox /> }} />
        {toast && <NotificationStackHost />}
      </I18nProvider>
    </div>
  );
}
export const Bare = ({ children, height = 560 }: { children: ReactNode; height?: number }) => <div style={{ height }}><I18nProvider><DashboardPage sessions={SESSIONS} part={null} bare path="/buzz" overlay={{ path: "/buzz", part: children }} /></I18nProvider></div>;

// ── Settings section (runtime kit) ───────────────────────────────────────────
const KEY = "a4537b398771832eb1c2e59935d422a0e6b07ea158dbb2eb01ae0a76caf1a36f";
const CMD = `./run.sh add-member ${KEY}`;
export function Settings({ state }: { state: "new" | "waiting" | "online" }) {
  const [modes, setModes] = useState<Record<string, string>>({ dashboards: "all", releases: "mentions" });
  const [text, setText] = useState(false);
  const [url, setUrl] = useState(state === "new" ? "" : "wss://buzz.example.com");
  const [name, setName] = useState(ME);
  return (
    <I18nProvider><div className="flex flex-col gap-4 bg-[var(--bg-primary)] p-4 text-[var(--text-primary)]">
      <SettingsItem title="Buzz server" subtitle={state === "new" ? "Connect this dashboard to your team's Buzz server." : `Connected as ${ME}`.replace("Connected", state === "online" ? "Connected" : "Joining")} status={state === "new" ? <SettingsStatusPill tone="neutral">Not set up</SettingsStatusPill> : state === "waiting" ? <SettingsStatusPill tone="warning">Waiting for admission</SettingsStatusPill> : <SettingsStatusPill tone="success">Online</SettingsStatusPill>}>
        <div className="space-y-3">
          <TextField label="Server address" hint="Starts with wss://" value={url} onChange={setUrl} placeholder="wss://buzz.example.com" />
          <TextField label="Name in Buzz" hint="Your team sees this name on every message from this dashboard." value={name} onChange={setName} />
        </div>
      </SettingsItem>
      {state === "waiting" && (
        <SettingsNotice tone="warning" testId="admission" actions={<SettingsCopyButton text={CMD} label="Copy command" />}>
          <strong className="block">A Buzz owner must let this dashboard in</strong>
          <span className="block">Send them this command to run on the Buzz server. The dashboard connects by itself within 5 minutes after that.</span>
          <code className="mt-2 block break-all rounded bg-[var(--bg-code)] p-2 font-mono text-[12px] text-[var(--text-primary)]">{CMD}</code>
        </SettingsNotice>
      )}
      {state === "online" && <>
        <SettingsGroup title="Channels" collapsible={false} help="A Buzz member adds this dashboard to a channel. New channels start with mentions only.">
          <div className="space-y-3">
            {CHANNELS.map((c) => <SelectField key={c} label={c} hint={null} value={modes[c] ?? "mentions"} onChange={(v) => setModes({ ...modes, [c]: v })} options={[{ value: "mentions", label: "Mentions only" }, { value: "all", label: "All messages" }, { value: "off", label: "Off" }]} />)}
            <SettingsItem title="hiring" subtitle="This dashboard was removed from the channel. Messages received earlier are kept." status={<SettingsStatusPill tone="neutral">No access</SettingsStatusPill>} />
          </div>
        </SettingsGroup>
        <SettingsGroup title="Phone and desktop alerts" collapsible={false}>
          <ToggleField label="Show message text in alerts" hint="Off: alerts name only the sender and channel. On: the text also passes through the push service of your browser or phone." value={text} onChange={setText} />
        </SettingsGroup>
        <SettingsGroup title="Identity" collapsible={false}>
          <SettingsFacts rows={[["Public key", <span key="k" className="break-all font-mono">{KEY}</span>]]} />
          <button type="button" className={`${SECONDARY} mt-3`}>Replace identity</button>
        </SettingsGroup>
      </>}
    </div></I18nProvider>
  );
}
