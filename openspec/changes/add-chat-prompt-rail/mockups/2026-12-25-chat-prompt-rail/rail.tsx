// PROPOSED prompt rail over the SHIPPED ChatView. Mock code: it reads ChatView's DOM (`data-row-key`) for
// the current position; the real one would read the virtualizer inside ChatView.
import { ChatView, type ChatViewHandle } from "@app/components/chat/ChatView.tsx";
import { type ChatMessage, createInitialState } from "@app/lib/chat/event-reducer.ts";
import { createHistoryGapRow, createHistoryGapState } from "@app/lib/chat/history-gap.ts";
import { mdiChevronDown, mdiChevronUp } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, Issue } from "mock-site/kit";
import { type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EARLIER_MESSAGES, HEAD_MESSAGES, MESSAGES } from "./data.ts";

export type Placement = "left" | "overlay" | "right";
interface Prompt { id: string; turn: number; at: number; text: string; reply: string }

const SPACING = 12;
const MIN_SPACING = 5;
const plain = (s: string) => s.replace(/[*`>#|]/g, "").replace(/\s+/g, " ").trim();
const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));

function promptsOf(messages: ChatMessage[]): Prompt[] {
  const out: Prompt[] = [];
  messages.forEach((m, at) => {
    if (m.role === "user") out.push({ id: m.id, turn: m.turnIndex ?? -1, at, text: plain(m.content), reply: "" });
    else if (m.role === "assistant" && out.length > 0) out[out.length - 1].reply = plain(m.content);
  });
  return out;
}

/** First and last prompt whose turn is on screen, and whether the transcript is at its end. */
function usePosition(host: RefObject<HTMLDivElement | null>, messages: ChatMessage[], prompts: Prompt[]) {
  const [pos, setPos] = useState({ first: -1, last: -1, atEnd: true });
  useEffect(() => {
    const el = host.current?.querySelector<HTMLElement>('[data-testid="chat-scroll-container"]');
    if (!el) return;
    const at = new Map(messages.map((m, i) => [m.id, i]));
    let raf = 0;
    const read = () => {
      const box = el.getBoundingClientRect();
      const seen: number[] = [];
      for (const row of el.querySelectorAll<HTMLElement>("[data-row-key]")) {
        const r = row.getBoundingClientRect();
        const index = at.get(row.dataset.rowKey ?? "");
        if (index !== undefined && r.bottom > box.top + 24 && r.top < box.bottom) seen.push(index);
      }
      if (seen.length === 0) return;
      const turnAt = (i: number) => prompts.filter((p) => p.at <= i).length - 1;
      const next = { first: turnAt(Math.min(...seen)), last: turnAt(Math.max(...seen)), atEnd: el.scrollHeight - el.scrollTop - el.clientHeight < 8 };
      setPos((p) => (p.first === next.first && p.last === next.last && p.atEnd === next.atEnd ? p : next));
    };
    const queue = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(read); };
    queue();
    const settle = window.setTimeout(queue, 300);
    el.addEventListener("scroll", queue, { passive: true });
    return () => { cancelAnimationFrame(raf); clearTimeout(settle); el.removeEventListener("scroll", queue); };
  }, [host, messages, prompts]);
  return pos;
}

function StepButton({ dir, disabled, onClick }: { dir: "previous" | "next"; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" data-testid={`rail-${dir}`} aria-label={`${dir === "previous" ? "Previous" : "Next"} prompt`} title={`${dir === "previous" ? "Previous" : "Next"} prompt`}
      disabled={disabled} onClick={onClick}
      className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)] disabled:opacity-30">
      <Icon path={dir === "previous" ? mdiChevronUp : mdiChevronDown} size={0.7} />
    </button>
  );
}

function Rail({ prompts, pos, side, maxHeight, onJump, breakAt, onBreak }: {
  prompts: Prompt[]; pos: { first: number; last: number; atEnd: boolean }; side: "left" | "right"; maxHeight: number;
  onJump: (index: number) => void;
  /** Prompts before the missing messages; undefined = nothing missing. */
  breakAt?: number; onBreak?: () => void;
}) {
  const [active, setActive] = useState<number | null>(null);
  // A jump near the end cannot bring its prompt to the top: keep the chosen one current until the user scrolls.
  const [chosen, setChosen] = useState<number | null>(null);
  useEffect(() => {
    const release = () => setChosen(null);
    window.addEventListener("wheel", release, { passive: true });
    window.addEventListener("touchmove", release, { passive: true });
    return () => { window.removeEventListener("wheel", release); window.removeEventListener("touchmove", release); };
  }, []);
  const last = prompts.length - 1;
  const current = chosen ?? (pos.atEnd ? last : pos.first);
  // The break takes its own slot, so it never covers a mark.
  const slots = last + (breakAt === undefined ? 0 : 1);
  const slotOf = (i: number) => (breakAt !== undefined && i >= breakAt ? i + 1 : i);
  const height = Math.min(slots * SPACING, maxHeight);
  const markCount = Math.min(slots + 1, Math.floor(height / MIN_SPACING) + 1);
  const markOf = (i: number) => (slots === 0 ? 0 : Math.round((slotOf(i) / slots) * (markCount - 1)));
  const breakMark = breakAt === undefined ? -1 : Math.round((breakAt / slots) * (markCount - 1));
  const jump = (i: number) => { setChosen(i); onJump(i); };
  const fromPointer = (e: PointerEvent<HTMLElement> | React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const slot = clamp(Math.round(((e.clientY - r.top - 6) / (r.height - 12)) * slots), slots);
    return clamp(breakAt !== undefined && slot > breakAt ? slot - 1 : slot, last);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const base = active ?? current;
    const next = { ArrowDown: base + 1, ArrowUp: base - 1, Home: 0, End: last }[e.key];
    if (next !== undefined) { e.preventDefault(); setActive(clamp(next, last)); }
    else if (e.key === "Escape") setActive(null);
  };
  const shown = active === null ? null : prompts[active];
  const edge = side === "left" ? "left-0 origin-left" : "right-0 origin-right";
  return (
    <nav aria-label="Prompts in this chat" data-testid="prompt-rail" className="flex w-8 flex-col items-center gap-1">
      <StepButton dir="previous" disabled={current <= 0} onClick={() => jump(current - 1)} />
      <div className="relative">
        {breakAt !== undefined ? (
          <button type="button" data-testid="rail-break" aria-label="Messages not loaded here. Go to Load earlier" title="Messages not loaded here. Go to Load earlier" onClick={onBreak}
            className="absolute left-0 z-10 flex h-3 w-7 items-center" style={{ top: (breakAt / slots) * height }}>
            <span className="w-6 border-t-2 border-dotted border-[var(--text-secondary)]" />
          </button>
        ) : null}
        <button type="button" data-testid="rail-track" aria-label={`Jump to prompt: ${(shown ?? prompts[clamp(current, last)])?.text ?? ""}`}
          className="relative block w-7 cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]" style={{ height: height + 12 }}
          onPointerMove={(e) => setActive(fromPointer(e))} onPointerLeave={() => setActive(null)}
          onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) setActive(clamp(current, last)); }} onBlur={() => setActive(null)} onKeyDown={onKeyDown}
          onClick={(e) => jump(e.detail === 0 ? (active ?? current) : fromPointer(e))}>
          {Array.from({ length: markCount }, (_, m) => {
            if (m === breakMark) return null;
            const distance = active === null ? 9 : Math.abs(m - markOf(active));
            const isCurrent = m === markOf(clamp(current, last));
            const inView = m >= markOf(Math.max(pos.first, 0)) && m <= markOf(Math.max(pos.last, 0));
            const scale = distance === 0 ? 1 : distance === 1 ? 0.75 : isCurrent ? 0.7 : distance === 2 ? 0.55 : 0.4;
            return (
              <span key={m} aria-hidden="true" data-current={isCurrent || undefined}
                className={`absolute h-0.5 w-6 rounded-full transition-transform duration-150 motion-reduce:transition-none ${edge} ${isCurrent ? "bg-[var(--accent-blue)]" : distance === 0 || inView ? "bg-[var(--text-secondary)]" : "bg-[var(--text-tertiary)]"}`}
                style={{ top: 5 + (markCount === 1 ? 0 : (m / (markCount - 1)) * height), transform: `scaleX(${scale})` }} />
            );
          })}
        </button>
        {shown && active !== null ? (
          <div data-testid="rail-preview" className={`pointer-events-none absolute z-30 w-72 -translate-y-1/2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 shadow-lg ${side === "left" ? "left-9" : "right-9"}`}
            style={{ top: 6 + (slots === 0 ? 0 : (slotOf(active) / slots) * height) }}>
            <div className="truncate text-sm font-medium text-[var(--text-primary)]">{shown.text}</div>
            {shown.reply ? <div className="mt-1 line-clamp-3 text-xs text-[var(--text-secondary)]">{shown.reply}</div> : null}
            <div className="mt-1.5 text-[11px] tabular-nums text-[var(--text-secondary)]">Prompt {active + 1} of {prompts.length}</div>
          </div>
        ) : null}
      </div>
      <StepButton dir="next" disabled={current >= last} onClick={() => jump(current + 1)} />
    </nav>
  );
}

const PAD: Record<Placement, string> = { left: "padding-left:44px", overlay: "", right: "padding-right:44px" };

/** The shipped transcript; `placement` adds the proposed rail, without it this is today's chat. */
export function Chat({ placement, ring = "1", tip, messages: initial = MESSAGES, gap = false, issue }: {
  placement?: Placement; ring?: string; tip?: string; messages?: ChatMessage[]; gap?: boolean; issue?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const chat = useRef<ChatViewHandle>(null);
  const [loaded, setLoaded] = useState(!gap);
  const [height, setHeight] = useState(400);
  useEffect(() => { if (host.current) setHeight(host.current.clientHeight); }, []);
  const messages = useMemo(() => (gap ? (loaded ? [...HEAD_MESSAGES, ...EARLIER_MESSAGES, ...initial] : [...HEAD_MESSAGES, createHistoryGapRow(), ...initial]) : initial), [gap, loaded, initial]);
  const historyGap = useMemo(() => (loaded ? undefined : ({ ...createHistoryGapState({ headMaxSeq: 40, tailMinSeq: 640, gapCount: 599, oldestGapSeq: 41, windowShape: "head-tail" }), armed: true, dividerPlaced: true })), [loaded]);
  const state = useMemo(() => ({ ...createInitialState(), messages }), [messages]);
  const prompts = useMemo(() => promptsOf(messages), [messages]);
  const toolContext = useMemo(() => ({ cwd: "/Users/robson/work/billing-app", sessionId: "s-export" }), []);
  const pos = usePosition(host, messages, prompts);
  const loadEarlier = useCallback(() => setLoaded(true), []);
  const jump = useCallback((i: number) => chat.current?.scrollToTurn(prompts[i].turn), [prompts]);

  const gapAt = messages.findIndex((m) => m.role === "historyGap");
  // Mock only: the real rail jumps by row key through ChatView. Here: go to the prompt after the gap, then up to the divider.
  const toGap = useCallback(() => {
    const next = prompts.findIndex((p) => p.at > gapAt);
    if (next >= 0) jump(next);
    window.setTimeout(() => {
      const el = host.current?.querySelector<HTMLElement>('[data-testid="chat-scroll-container"]');
      const gapRow = host.current?.querySelector<HTMLElement>('[data-testid="history-gap-divider"]');
      if (el && gapRow) el.scrollTop += gapRow.getBoundingClientRect().top - el.getBoundingClientRect().top - 60;
    }, 250);
  }, [prompts, gapAt, jump]);

  let rail: ReactNode = null;
  if (placement) {
    const body = (
      <Rail prompts={prompts} pos={pos} side={placement === "right" ? "right" : "left"} maxHeight={Math.max(64, height - 190)} onJump={jump} breakAt={loaded ? undefined : prompts.filter((p) => p.at < gapAt).length} onBreak={toGap} />
    );
    rail = (
      <div data-testid="rail-zone" className={`absolute inset-y-0 z-20 flex items-center ${placement === "right" ? "right-4" : "left-1"} ${placement === "overlay"
        ? "pr-1 opacity-0 transition-opacity duration-150 hover:opacity-100 focus-within:opacity-100 motion-reduce:transition-none" : "pointer-events-none"}`}>
        <div className={`pointer-events-auto ${placement === "overlay" ? "rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1 shadow-lg" : ""}`}>
          <Fix n={ring} tip={tip ?? "Rail"} block>{body}</Fix>
        </div>
      </div>
    );
  }
  return (
    <div ref={host} data-rail={placement} className="relative flex h-full min-h-0 flex-col">
      {placement && PAD[placement] ? <style>{`[data-rail="${placement}"] [data-testid="chat-scroll-container"]{${PAD[placement]}}`}</style> : null}
      <ChatView ref={chat} sessionId="s-export" state={state} toolContext={toolContext} historyGap={historyGap} onLoadEarlier={loadEarlier} />
      {rail}
      {issue ? <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2"><Issue n={ring} tip={issue}><span className="block h-9 w-9" /></Issue></div> : null}
    </div>
  );
}
