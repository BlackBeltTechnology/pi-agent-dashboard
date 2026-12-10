// Shared mock-only helpers for the mobile-enter-newline mocks (helper dir, NOT a mock: `_`-prefixed,
// no mock.tsx). Imported as `@enter-key/chat.tsx` (alias in mockups/mock-site.config.ts).
// Real components: CommandInput (today's composer). Mock-only, Proposed side:
//  - `touch`: a capture-phase keydown shim stands in for the proposed touch rule: an unmodified Return
//    does not reach CommandInput's send handler, so the browser (user-event in scripts) inserts the
//    newline. With the /command list open the shim steps aside and Return still picks the item;
//  - `midSend`: the mid-turn Send (every device) and the touch footer hint are portaled into the real
//    composer DOM (after `stop-split`, at the start of `composer-footer`). Their classes copy
//    CommandInput's Send button and footer hint verbatim.
// The reviewer's pane is not a touch device, so "touch" is a prop here, never `(pointer: coarse)`.

import { CommandInput } from "@app/components/chat/CommandInput.tsx";
import type { CommandInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { locateSession } from "@locate/dashboard-page.tsx";
import { mdiCellphone, mdiMonitor, mdiSendVariant } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix } from "mock-site/kit";
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const noop = () => {};
export const CWD = "/Users/robson/Project/pi-agent-dashboard";
const MODEL = "anthropic/claude-sonnet-4-5";

const COMMANDS: CommandInfo[] = [
  { name: "reload", description: "Reload extensions, skills and prompts", source: "extension" },
  { name: "review", description: "Review the current diff", source: "prompt" },
  { name: "btw", description: "Ask in the side thread", source: "extension" },
];

// ChatView user bubble classes (shipped).
const USER_BUBBLE = "bg-blue-500/10 border border-blue-500/20 border-l-2 border-l-blue-400 rounded-xl shadow-md px-4 py-2";
// CommandInput.tsx send-button classes (shipped), reused for the mid-turn Send.
const SEND_BTN = "focus-ring flex-none flex items-center justify-center min-w-[44px] min-h-[44px] rounded-lg bg-[var(--text-primary)] text-[var(--bg-primary)] hover:opacity-90";
const KBD = "font-mono text-[10px] text-[var(--text-secondary)]";

export const textarea = "textarea";
export const PHONE_H = "h-[600px]";
// 460: the composer root caps at 40% of the column; at 380 a working composer clipped (scrollbar).
export const DESK_H = "h-[460px]";
// 480: Current and Proposed sit side by side in the review column (.mk-pair wraps when 2 panes + gaps
// overflow it; 820 and 560 stacked them at a 1440px window).
export const DESK_W = 480;

export const SESSIONS = [
  locateSession("s-main", "Composer Return key on phones", CWD, { status: "streaming" }),
  locateSession("s-docs", "Docs: composer dock", CWD),
];

type Sent = { text: string; delivery?: "steer" | "followUp" };

// ---------------------------------------------------------------------------------------------
// Device strip (identical in both panes, R1): tells phone and desktop frames apart
// ---------------------------------------------------------------------------------------------

function Device({ kind, children }: { kind: "phone" | "desktop"; children: ReactNode }) {
  return (
    <div className="flex flex-col bg-[var(--bg-primary)]">
      <div data-testid="device-strip" className="flex flex-none items-center gap-1.5 border-b border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3 py-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
        <Icon path={kind === "phone" ? mdiCellphone : mdiMonitor} size={0.55} aria-hidden="true" />
        {kind === "phone" ? "Phone · touch" : "Desktop · mouse / trackpad"}
      </div>
      {children}
    </div>
  );
}
export const onPhone = (slot: ReactNode) => <Device kind="phone">{slot}</Device>;
export const onDesktop = (slot: ReactNode) => <Device kind="desktop">{slot}</Device>;

// ---------------------------------------------------------------------------------------------
// Mock-only portal slot into the real composer DOM
// ---------------------------------------------------------------------------------------------

/** A `display: contents` span kept next to an element CommandInput renders (re-placed on every DOM change). */
function useSlot(root: RefObject<HTMLElement | null>, selector: string, where: "after" | "prepend"): HTMLElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const r = root.current;
    if (!r) return;
    const el = document.createElement("span");
    el.style.display = "contents";
    el.dataset.mockSlot = "";
    const place = () => {
      const anchor = r.querySelector(selector);
      if (!anchor) { if (el.isConnected) el.remove(); return; }
      if (where === "after" ? anchor.nextSibling !== el : anchor.firstChild !== el) {
        if (where === "after") anchor.after(el); else anchor.prepend(el);
      }
    };
    place();
    setSlot(el);
    const mo = new MutationObserver(place);
    mo.observe(r, { childList: true, subtree: true });
    return () => { mo.disconnect(); el.remove(); };
  }, [root, selector, where]);
  return slot;
}

/** Proposed, every device: Send beside `[after turn | Stop]` while working, shown when the draft has text. */
function MidTurnSend({ root, visible, onSend }: { root: RefObject<HTMLElement | null>; visible: boolean; onSend: () => void }) {
  const slot = useSlot(root, '[data-testid="stop-split"]', "after");
  if (!slot || !visible) return null;
  return createPortal(
    <Fix n={2} tip="Send steers while working">
      {/* ml-1.5 on top of the toolbar's gap-1.5: keeps Send a clear step away from Stop (error prevention). */}
      <button type="button" onClick={onSend} className={`${SEND_BTN} ml-1.5`} title="Send (steer)" aria-label="Send (steer)" data-testid="send-while-working">
        <Icon path={mdiSendVariant} size={0.8} />
      </button>
    </Fix>,
    slot,
  );
}

/** Proposed, touch: the footer's first hint says what Return does now. Hides today's `⏎ send · ⇧⏎ newline ·`. */
function TouchHint({ root }: { root: RefObject<HTMLElement | null> }) {
  const slot = useSlot(root, '[data-testid="composer-footer"]', "prepend");
  if (!slot) return null;
  return createPortal(
    <>
      <style>{'[data-mock-touch] [data-testid="composer-footer"] > span:nth-child(n+2):nth-child(-n+5){display:none}'}</style>
      <Fix n={3} tip="Hint: Return = newline">
        <span data-testid="touch-hint">
          <kbd className={KBD}>⏎</kbd> newline<span className="opacity-50 mx-1">·</span>
          <Icon path={mdiSendVariant} size={0.45} className="inline align-[-2px] text-[var(--text-secondary)]" /> send
          <span className="opacity-50 mx-1">·</span>
        </span>
      </Fix>
    </>,
    slot,
  );
}

// ---------------------------------------------------------------------------------------------
// Chat column: transcript + real composer
// ---------------------------------------------------------------------------------------------

function Transcript({ sent, working }: { sent: Sent[]; working: boolean }) {
  return (
    <div data-testid="transcript" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
      <div className="max-w-[90%] text-sm leading-relaxed text-[var(--text-secondary)]">
        Moved the Return decision into <code className="px-1 rounded bg-[var(--bg-tertiary)] text-[0.85em]">enter-key.ts</code>.
        {working ? " Running the client tests now…" : " Client tests pass."}
      </div>
      {sent.map((s, i) => (
        <div key={i} className="flex flex-col items-end gap-0.5" data-testid="sent-bubble">
          <div className={`${USER_BUBBLE} max-w-[85%] text-sm text-[var(--text-primary)] whitespace-pre-wrap break-words`}>{s.text}</div>
          <span className="text-[10px] text-[var(--text-tertiary)]">{working ? (s.delivery === "followUp" ? "queued" : "steering") : "sent"}</span>
        </div>
      ))}
    </div>
  );
}

export function Chat({ touch, working = false, initialDraft = "", ring, midSend = touch, history }: {
  touch: boolean; working?: boolean; initialDraft?: string; ring?: (column: ReactNode) => ReactNode;
  /** Proposed mid-turn Send (every device); Current panes leave it off. Defaults to the touch shim. */
  midSend?: boolean;
  /** Previously sent prompts, newest first (ArrowUp recall). */
  history?: string[];
}) {
  const [draft, setDraft] = useState(initialDraft);
  const [sent, setSent] = useState<Sent[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  // Proposed touch rule (shim): an unmodified Return never reaches the send handler; the browser
  // inserts the newline. With the /command or @file list open, Return still picks the item.
  const onKeyDownCapture = (e: KeyboardEvent) => {
    if (!touch || e.key !== "Enter" || e.shiftKey || e.altKey || e.metaKey || e.ctrlKey) return;
    // The list renders outside this wrapper (portal): ask the pane document.
    if (rootRef.current?.ownerDocument.querySelector("[data-dropdown-index]")) return;
    e.stopPropagation();
  };
  const send = (text: string, delivery?: "steer" | "followUp") => setSent((s) => [...s, { text, delivery }]);
  const composer = (
    <CommandInput commands={COMMANDS} onSend={(text, _images, delivery) => send(text, delivery)}
      sessionStatus={working ? "streaming" : "idle"} onAbort={noop} onStopAfterTurn={noop}
      sessionId="s-main" currentCwd={CWD} model={MODEL} draft={draft} onDraftChange={setDraft} history={history} />
  );
  // The composer must be a DIRECT child of the full-height chat column (as in ChatView): its root
  // carries `max-h-[40%]`, so a short wrapper would clamp it to its 72px minimum. The ring therefore
  // wraps the whole column, stretched by the `grid h-full` host.
  const column = (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg-primary)]">
      <Transcript sent={sent} working={working} />
      {composer}
    </div>
  );
  return (
    <div ref={rootRef} onKeyDownCapture={onKeyDownCapture} data-mock-touch={touch ? "" : undefined}
      className="grid h-full min-h-0">
      {ring ? ring(column) : column}
      {midSend && working ? (
        <MidTurnSend root={rootRef} visible={draft.trim().length > 0} onSend={() => { send(draft.trim(), "steer"); setDraft(""); }} />
      ) : null}
      {touch ? <TouchHint root={rootRef} /> : null}
    </div>
  );
}
