// Dictation mock parts. Real: CommandInput, settings field kit. Mock-only: the mic control (portaled to where the
// proposed `composer-toolbar-action` slot sits, since the slot does not exist yet) and the live text area.
// Recognition is simulated by a timer; no microphone is used.
import { CommandInput } from "@app/components/chat/CommandInput.tsx";
import {
  FieldShell, SelectField, SettingsGroup, SettingsNotice, SettingsStatusPill, TextAreaField, TextField, ToggleField,
} from "@rt/index.ts";
import { mdiAlertCircleOutline, mdiClose, mdiCloudOutline, mdiLaptop, mdiLoading, mdiMicrophone, mdiMicrophoneOff } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix } from "mock-site/kit";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export const CWD = "/Users/robson/Project/pi-agent-dashboard";
const noop = () => {};
const MODEL = "anthropic/claude-sonnet-4-5";
const SPOKEN = "Refactor the WebSocket reconnect logic in the bridge extension, then run the Vitest suite.".split(" ");

export type Phase = "idle" | "starting" | "recording" | "silent" | "finishing" | "failed" | "switched" | "unavailable" | "ask-cloud";
export type Variant = "strip" | "popover";

/** Keeps a span directly before the composer's action cluster (the proposed slot position). */
function useSlotBeforeAction(root: RefObject<HTMLElement | null>): HTMLElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const r = root.current;
    if (!r) return;
    const el = document.createElement("span");
    el.className = "relative flex-none inline-flex";
    const place = () => {
      const row = r.querySelector('[data-testid="composer-settings-row"]');
      if (!row) return;
      const anchor = r.querySelector('[data-testid="stop-split"]') ?? [...row.children].filter((c) => c !== el).at(-1);
      if (anchor && anchor.previousSibling !== el) anchor.before(el);
    };
    place();
    setSlot(el);
    const mo = new MutationObserver(place);
    mo.observe(r, { childList: true, subtree: true });
    return () => { mo.disconnect(); el.remove(); };
  }, [root]);
  return slot;
}

/** Input level. Decorative: the state is always written out next to it. */
function Level({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" data-testid="level" className="inline-flex h-4 flex-none items-center gap-0.5">
      {[6, 12, 16, 9, 13].map((h, i) => (
        <span key={i} className={`w-0.5 rounded-full bg-[var(--severity-error-fg)] ${on ? "motion-safe:animate-pulse" : "opacity-40"}`}
          style={{ height: on ? h : 3, animationDelay: `${i * 120}ms` }} />
      ))}
    </span>
  );
}

const LINK = "focus-ring rounded px-2 min-h-[32px] text-xs font-semibold text-[var(--text-primary)] border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] hover:bg-[var(--bg-hover)]";

interface LiveProps { phase: Phase; finals: string; partial: string; secs: number; engine: "soniox" | "tinyasr"; onCancel: () => void }

function LiveText({ phase, finals, partial, secs, engine, onCancel }: LiveProps) {
  const time = `0:${String(secs).padStart(2, "0")}`;
  const where = engine === "soniox" ? "Soniox · cloud" : "tinyasr · on this device";
  const head: Partial<Record<Phase, ReactNode>> = {
    starting: <><Icon path={mdiLoading} size={0.6} className="motion-safe:animate-spin" aria-hidden="true" /> Opening microphone…</>,
    recording: <><Level on /> Listening <span className="font-mono">{time}</span></>,
    switched: <><Level on /> Listening <span className="font-mono">{time}</span></>,
    silent: <><Level on={false} /> No sound from “MacBook Pro Microphone”</>,
    finishing: <><Icon path={mdiLoading} size={0.6} className="motion-safe:animate-spin" aria-hidden="true" /> Finishing…</>,
    failed: <><Icon path={mdiAlertCircleOutline} size={0.6} aria-hidden="true" /> Connection to Soniox lost</>,
    "ask-cloud": <><Icon path={mdiAlertCircleOutline} size={0.6} aria-hidden="true" /> tinyasr stopped working</>,
  };
  const bad = phase === "failed" || phase === "ask-cloud";
  return (
    <div data-testid="live-text" data-phase={phase} className="flex flex-col gap-1.5 text-sm">
      <div className="flex min-h-[32px] items-center gap-2">
        <span role="status" className={`inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold ${bad ? "text-[var(--severity-error-fg)]" : phase === "silent" ? "text-[var(--severity-warning-fg)]" : "text-[var(--text-primary)]"}`}>
          {head[phase]}
        </span>
        <span className="flex-1" />
        <span className="inline-flex flex-none items-center gap-1 text-[11px] text-[var(--text-secondary)]">
          <Icon path={engine === "soniox" ? mdiCloudOutline : mdiLaptop} size={0.5} aria-hidden="true" /> {where}
        </span>
        <button type="button" onClick={onCancel} data-testid="dict-cancel" aria-label="Cancel dictation" title="Cancel dictation (Esc)"
          className="focus-ring inline-flex size-8 flex-none items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
          <Icon path={mdiClose} size={0.6} aria-hidden="true" />
        </button>
      </div>
      {phase === "switched" ? <p className="m-0 text-xs text-[var(--text-secondary)]">Soniox failed, so tinyasr took over. Nothing was lost.</p> : null}
      {finals || partial ? (
        <p className="m-0 max-h-24 overflow-y-auto leading-relaxed text-[var(--text-primary)]">
          {finals} <span data-testid="partial" className="text-[var(--text-secondary)] underline decoration-dotted underline-offset-4">{partial}</span>
        </p>
      ) : phase === "recording" ? <p className="m-0 text-[var(--text-secondary)]">Speak now…</p> : null}
      {phase === "failed" ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={LINK}>Try again with the recording</button>
          <button type="button" className={LINK}>Insert this text</button>
          <button type="button" className={LINK}>Discard</button>
        </div>
      ) : null}
      {phase === "ask-cloud" ? (
        <>
          <p className="m-0 text-xs text-[var(--text-secondary)]">Your recording is still only on this device. Send it to Soniox to finish?</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={LINK}>Send to Soniox</button>
            <button type="button" className={LINK}>Keep it here</button>
          </div>
        </>
      ) : null}
    </div>
  );
}

function MicButton({ phase, onClick }: { phase: Phase; onClick: () => void }) {
  const on = phase === "recording" || phase === "silent" || phase === "switched";
  const off = phase === "unavailable";
  const label = on ? "Stop dictation and insert the text (Ctrl+M)" : off ? "Dictation needs HTTPS or localhost" : "Dictate (Ctrl+M)";
  return (
    <button type="button" data-testid="dict-mic" data-phase={phase} aria-label={label} title={label} aria-pressed={on} aria-disabled={off || undefined}
      onMouseDown={(e) => e.preventDefault()} onClick={onClick}
      className={`focus-ring mr-1.5 inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold ${
        on ? "border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] px-3 text-[var(--severity-error-fg)]"
          : off ? "cursor-not-allowed border-transparent text-[var(--text-muted)]"
            : "border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"}`}>
      {phase === "starting" || phase === "finishing"
        ? <Icon path={mdiLoading} size={0.8} className="motion-safe:animate-spin" aria-hidden="true" />
        : <Icon path={off ? mdiMicrophoneOff : mdiMicrophone} size={0.8} aria-hidden="true" />}
      {on ? "Done" : null}
    </button>
  );
}

export interface DictChatProps {
  /** Omit the mic: today's composer. */
  today?: boolean;
  variant?: Variant;
  phase?: Phase;
  words?: number;
  engine?: "soniox" | "tinyasr";
  working?: boolean;
  initialDraft?: string;
  height?: string;
  ring?: boolean;
}

export function DictChat({ today, variant = "strip", phase: p0 = "idle", words = 0, engine = "soniox", working, initialDraft = "", height = "h-[480px]", ring }: DictChatProps) {
  const [draft, setDraft] = useState(initialDraft);
  const [phase, setPhase] = useState<Phase>(p0);
  const [n, setN] = useState(words);
  const live = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const slot = useSlotBeforeAction(root);
  const column = useRef<HTMLDivElement>(null);
  const [gap, setGap] = useState(120);
  useEffect(() => {
    if (slot && column.current) setGap(Math.round(column.current.getBoundingClientRect().bottom - (slot.closest('[data-testid="composer-settings-row"]')?.parentElement ?? slot).getBoundingClientRect().top + 8));
  }, [slot, phase]);

  useEffect(() => {
    if (!live.current) return;
    if (phase === "starting") { const t = setTimeout(() => setPhase("recording"), 700); return () => clearTimeout(t); }
    if (phase === "recording") { const t = setInterval(() => setN((x) => Math.min(x + 1, SPOKEN.length)), 220); return () => clearInterval(t); }
    if (phase === "finishing") {
      const t = setTimeout(() => {
        setDraft((d) => (d.trim() ? `${d.trimEnd()} ` : "") + SPOKEN.slice(0, n).join(" "));
        setPhase("idle");
      }, 700);
      return () => clearTimeout(t);
    }
  }, [phase, n]);

  const click = () => {
    live.current = true;
    if (phase === "idle") { setN(0); setPhase("starting"); } else if (phase === "recording") setPhase("finishing");
  };
  const cancel = () => { live.current = true; setN(0); setPhase("idle"); };
  const open = phase !== "idle" && phase !== "unavailable";
  const cut = phase === "finishing" ? n : Math.max(0, n - 3);
  const liveText = <LiveText phase={phase} finals={SPOKEN.slice(0, cut).join(" ")} partial={SPOKEN.slice(cut, n).join(" ")} secs={Math.ceil(n * 0.45)} engine={engine} onCancel={cancel} />;
  const mic = <MicButton phase={phase} onClick={click} />;
  const wrap = (node: ReactNode, id: number, tip: string) => (ring ? <Fix n={id} tip={tip} block={id === 2}>{node}</Fix> : node);

  return (
    <div ref={column} className={`relative flex ${height} flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]`}>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-3 text-sm leading-relaxed text-[var(--text-secondary)]">
        <p className="m-0">The bridge now retries with backoff. {working ? "Running the extension tests…" : "Extension tests pass."}</p>
      </div>
      <div ref={root} className="contents">
        {!today && open && variant === "strip" ? wrap(
          <div data-testid="live-strip" className="mx-3 mb-1 flex-none rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3 py-1.5">{liveText}</div>, 2, "Live text above the composer") : null}
        <CommandInput commands={[]} onSend={noop} draft={draft} onDraftChange={setDraft} sessionId="s1"
          sessionStatus={working ? "streaming" : "idle"} onAbort={noop} model={MODEL} onSelectModel={noop} thinkingLevel="medium" currentCwd={CWD} />
      </div>
      {!today && slot ? createPortal(
        <>
          {wrap(mic, 1, "Mic beside Send")}
        </>, slot) : null}
      {/* Outside the composer card: the card clips its overflow. */}
      {!today && variant === "popover" && open ? (
        <div data-testid="live-popover" style={{ bottom: gap }} className="absolute right-3 z-20 w-[340px] max-w-[85vw] rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3 py-1.5 shadow-lg">{liveText}</div>
      ) : null}
    </div>
  );
}

const ENGINES = {
  soniox: { where: "Audio and hint words are sent to Soniox.", langs: "60+ languages, can mix them in one dictation" },
  tinyasr: { where: "Audio never leaves this device.", langs: "75 languages, one per dictation. Can miss phrases, so check the text" },
};

/** Proposed Settings › Plugins › Dictation. Engine fields come from the engine's own description. */
export function DictationSettings({ engine: e0 = "soniox" }: { engine?: "soniox" | "tinyasr" }) {
  const [engine, setEngine] = useState(e0);
  const [device, setDevice] = useState("same");
  const [lang, setLang] = useState("hu");
  const [fallback, setFallback] = useState("none");
  const [ctx, setCtx] = useState(true);
  const [terms, setTerms] = useState("Vitest, WebSocket, Ceph, MinIO");
  const [key, setKey] = useState("");
  const e = ENGINES[engine];
  return (
    <div className="bg-[var(--bg-secondary)] p-4 text-[var(--text-primary)]" data-testid="dictation-settings">
      <SettingsGroup title="Speech engine" collapsible={false}
        meta={engine === "soniox" ? <SettingsStatusPill tone="success">Ready</SettingsStatusPill> : <SettingsStatusPill tone="warning">Download needed</SettingsStatusPill>}>
        <SelectField label="Engine" value={engine} onChange={(v) => setEngine(v as "soniox" | "tinyasr")} testIds={{ control: "engine" }}
          options={[{ value: "soniox", label: "Soniox (cloud)" }, { value: "tinyasr", label: "tinyasr (on this device)" }]} />
        <SettingsNotice tone="info">{e.where} {e.langs}.</SettingsNotice>
        {engine === "soniox" ? (
          <TextField label="Soniox API key" type="password" value={key} onChange={setKey} placeholder="Key is set. Enter a new one to replace it." autoComplete="new-password"
            hint="Stored encrypted on the dashboard server. Your browser only gets a key that expires within a minute." />
        ) : (
          <FieldShell label="Hungarian, Finnish, Estonian model" hint="Downloaded once by the dashboard server, then kept in this browser."
            control={({ id }) => <button id={id} type="button" data-testid="download" className={LINK}>Download 36 MB</button>} />
        )}
        <SelectField label="Language" value={lang} onChange={setLang} options={[{ value: "hu", label: "Hungarian" }, { value: "en", label: "English" }, { value: "de", label: "German" }]} />
      </SettingsGroup>
      <SettingsGroup title="This device" collapsible={false}>
        <SelectField label="Engine on this device" value={device} onChange={setDevice} hint="Only for this browser. Other devices keep the setting above."
          options={[{ value: "same", label: "Same as above" }, { value: "soniox", label: "Soniox (cloud)" }, { value: "tinyasr", label: "tinyasr (on this device)" }]} />
      </SettingsGroup>
      <SettingsGroup title="If the engine fails" collapsible={false}>
        <SelectField label="Switch to" value={fallback} onChange={setFallback} hint="Switching from an on-device engine to a cloud engine always asks first."
          options={[{ value: "none", label: "Nothing, let me choose" }, { value: "tinyasr", label: "tinyasr (on this device)" }]} />
      </SettingsGroup>
      <SettingsGroup title="Hint words" collapsible={false}>
        <TextAreaField label="Names and terms to recognise" value={terms} onChange={setTerms} hint="Up to 100, separated by commas." />
        <ToggleField label="Add folder name and git branch" value={ctx} onChange={setCtx} />
      </SettingsGroup>
    </div>
  );
}
