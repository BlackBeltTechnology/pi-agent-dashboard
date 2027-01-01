/** Live text and decisions above the composer (mockup 2026-12-31-dictation-mic, option A). See change: add-dictation-plugin. */
import { copyText, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiAlertCircleOutline, mdiClose, mdiCloudOutline, mdiInformationOutline, mdiLaptop, mdiLoading } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { type MessageKey, tr } from "../messages.js";
import type { EngineErrorCode } from "../shared/contract.js";
import type { MicErrorCode } from "./capture/source.js";
import { controller } from "./controller.js";
import type { DictationPhase, DictationView, Notice } from "./dictation.js";

type T = ReturnType<typeof useT>;

const FAILURE: Record<EngineErrorCode, MessageKey> = {
  auth: "failedAuth",
  network: "failedNetwork",
  quota: "failedQuota",
  unsupported: "failedUnsupported",
  internal: "failedInternal",
};
const MIC_ERROR: Record<MicErrorCode, MessageKey> = {
  "permission-denied": "micDenied",
  "no-device": "micNone",
  "in-use": "micInUse",
  "refused-by-app": "micRefusedByApp",
};
const NOTICE: Record<Notice, MessageKey> = {
  "nothing-heard": "noticeNothing",
  incomplete: "noticeIncomplete",
  "device-lost": "noticeDeviceLost",
  "stopped-by-app": "noticeStoppedByApp",
  limit: "noticeLimit",
  switched: "noticeSwitched",
};

const BUTTON =
  "focus-ring min-h-[32px] rounded border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]";

/** Input level. Decorative: the state is written next to it. */
function Level({ level }: { level: number }) {
  return (
    <span aria-hidden="true" className="inline-flex h-4 flex-none items-center gap-0.5">
      {[0.45, 0.8, 1, 0.7, 0.5].map((share, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: five fixed bars
        <span key={i} className="w-0.5 rounded-full bg-[var(--severity-error-fg)] motion-safe:transition-[height]" style={{ height: 3 + Math.round(13 * share * Math.sqrt(level)) }} />
      ))}
    </span>
  );
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const Glyph = ({ path, spin }: { path: string; spin?: boolean }) => (
  <Icon path={path} size={0.6} className={`flex-none ${spin ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" />
);

/** A strip with one status line and a close button; `children` go below the line. */
export function Strip({ phase, tone, announce, head, aside, closeLabel, onClose, onKeyDown, children }: {
  phase: string;
  tone: "normal" | "warning" | "error";
  /** Read the status line to screen readers when the strip appears. */
  announce?: boolean;
  head: ReactNode;
  aside?: ReactNode;
  closeLabel: string;
  onClose: () => void;
  onKeyDown?: (event: KeyboardEvent) => void;
  children?: ReactNode;
}) {
  const color = { normal: "text-[var(--text-primary)]", warning: "text-[var(--severity-warning-fg)]", error: "text-[var(--severity-error-fg)]" }[tone];
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only forwards Esc and the shortcut of the controls inside
    <div data-testid="dictation-strip" data-phase={phase} onKeyDown={onKeyDown} className="mb-1 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3 py-1.5 text-sm">
      <div className="flex min-h-[32px] items-center gap-2">
        <span role={announce ? (tone === "error" ? "alert" : "status") : undefined} className={`inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold ${color}`}>
          {head}
        </span>
        <span className="flex-1" />
        {aside}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClose}
          data-testid="dictation-close"
          aria-label={closeLabel}
          title={closeLabel}
          className="focus-ring inline-flex size-8 flex-none items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
        >
          <Glyph path={mdiClose} />
        </button>
      </div>
      {children}
    </div>
  );
}

const Note = ({ children }: { children: ReactNode }) => <p className="m-0 pb-1 text-xs text-[var(--text-secondary)]">{children}</p>;

/** Recognised text, scrolled to its end while it grows. */
function Words({ finals, partial }: { finals: string; partial: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: follow the text as it grows
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [finals, partial]);
  return (
    <p ref={ref} data-testid="dictation-text" className="m-0 max-h-24 overflow-y-auto whitespace-pre-wrap break-words pb-1 leading-relaxed text-[var(--text-primary)]">
      {finals.trimStart()}
      {partial && (
        <span data-testid="dictation-partial" className="text-[var(--text-secondary)] underline decoration-dotted underline-offset-4">
          {finals ? partial : partial.trimStart()}
        </span>
      )}
    </p>
  );
}

const isRunning = (phase: DictationPhase) => phase === "starting" || phase === "recording" || phase === "finishing";
const isProblem = (phase: DictationPhase) => phase === "failed" || phase === "ask-cloud" || phase === "mic-failed";

const noticeText = (t: T, view: DictationView, notice: Notice) => tr(t, NOTICE[notice], { from: view.switchedFrom?.label ?? "", to: view.engine.label });

/** The state in words, with a decorative glyph. */
function StatusLine({ view }: { view: DictationView }) {
  const t = useT();
  const engine = view.engine.label;
  const withGlyph = (path: string, text: string, spin = false) => (
    <>
      <Glyph path={path} spin={spin} /> {text}
    </>
  );
  switch (view.phase) {
    case "starting":
      return withGlyph(mdiLoading, tr(t, "starting"), true);
    case "recording":
      if (view.silent) {
        return (
          <>
            <Level level={0} /> {view.device ? tr(t, "noSound", { device: view.device }) : tr(t, "noSoundUnnamed")}
          </>
        );
      }
      return (
        <>
          <Level level={view.level} /> {tr(t, "listening")} <span className="font-mono">{clock(view.seconds)}</span>
        </>
      );
    case "finishing":
      return withGlyph(mdiLoading, tr(t, "finishing"), true);
    case "failed":
    case "ask-cloud":
      return withGlyph(mdiAlertCircleOutline, tr(t, FAILURE[view.failure ?? "internal"], { engine }));
    case "mic-failed":
      return withGlyph(mdiAlertCircleOutline, tr(t, MIC_ERROR[view.micError ?? "in-use"]));
    case "offered":
      return withGlyph(mdiInformationOutline, tr(t, "offered"));
    case "done":
      return withGlyph(mdiInformationOutline, view.notices.map((n) => noticeText(t, view, n)).join(" "));
  }
}

/** Notices below the status line, then the recognised text. */
function Body({ view }: { view: DictationView }) {
  const t = useT();
  const { phase, finals, partial, text } = view;
  const running = isRunning(phase);
  const live = running && (finals || partial);
  const kept = !running && phase !== "done" && text;
  const notes = phase === "done" ? [] : view.notices.filter((n) => n !== "nothing-heard").map((n) => noticeText(t, view, n));
  if (view.behind) notes.push(tr(t, "behind"));
  if (view.endingSoon) notes.push(tr(t, "endingSoon"));
  return (
    <>
      {notes.map((note) => (
        <Note key={note}>{note}</Note>
      ))}
      {live && <Words finals={finals} partial={partial} />}
      {kept && <Words finals={text} partial="" />}
      {phase === "recording" && !view.silent && !live && <p className="m-0 pb-1 text-[var(--text-secondary)]">{tr(t, "speakNow")}</p>}
    </>
  );
}

function CloudQuestion({ composerKey, engine }: { composerKey: string; engine: string }) {
  const t = useT();
  return (
    <>
      <Note>{tr(t, "askCloud", { engine })}</Note>
      <div className="flex flex-wrap gap-2 pb-1">
        <button type="button" className={BUTTON} data-testid="dictation-cloud-yes" onClick={() => controller.answerCloud(composerKey, true)}>
          {tr(t, "sendTo", { engine })}
        </button>
        <button type="button" className={BUTTON} data-testid="dictation-cloud-no" onClick={() => controller.answerCloud(composerKey, false)}>
          {tr(t, "keepHere")}
        </button>
      </div>
    </>
  );
}

/** What to do with a failed dictation, or with text that waited for its composer. */
function Choices({ composerKey, view }: { composerKey: string; view: DictationView }) {
  const t = useT();
  const [copied, setCopied] = useState<"copied" | "copyFailed" | null>(null);
  const failed = view.phase === "failed";
  return (
    <>
      {view.fallbackProblem && <Note>{tr(t, view.fallbackProblem === "language" ? "fallbackLanguage" : "fallbackNotReady", { engine: view.fallbackLabel ?? "" })}</Note>}
      <div className="flex flex-wrap gap-2 pb-1">
        {failed && (
          <button type="button" className={BUTTON} data-testid="dictation-retry" onClick={() => controller.retry(composerKey)}>
            {tr(t, "retry")}
          </button>
        )}
        {view.text && (
          <button type="button" className={BUTTON} data-testid="dictation-insert" onClick={() => controller.insert(composerKey)}>
            {tr(t, failed ? "insertSoFar" : "insert")}
          </button>
        )}
        {!failed && (
          <button type="button" className={BUTTON} data-testid="dictation-copy" onClick={() => void copyText(view.text).then((ok) => setCopied(ok ? "copied" : "copyFailed"))}>
            <span role="status">{tr(t, copied ?? "copy")}</span>
          </button>
        )}
        <button type="button" className={BUTTON} data-testid="dictation-discard" onClick={() => controller.cancel(composerKey)}>
          {tr(t, "discard")}
        </button>
      </div>
    </>
  );
}

function closeLabel(phase: DictationPhase): MessageKey {
  if (isRunning(phase)) return "cancelEsc";
  return phase === "done" || phase === "mic-failed" ? "close" : "discard";
}

export function LiveStrip({ composerKey, view, onKeyDown }: { composerKey: string; view: DictationView; onKeyDown: (event: KeyboardEvent) => void }) {
  const t = useT();
  const { phase, engine } = view;
  const running = isRunning(phase);
  const problem = isProblem(phase);
  const where = (running || problem) && (
    <span className="inline-flex flex-none items-center gap-1 text-[11px] text-[var(--text-secondary)]">
      <Icon path={engine.processing === "cloud" ? mdiCloudOutline : mdiLaptop} size={0.5} aria-hidden="true" />
      {engine.label} · {tr(t, engine.processing === "cloud" ? "cloud" : "onThisDevice")}
    </span>
  );
  return (
    <Strip
      phase={phase}
      tone={problem ? "error" : view.silent ? "warning" : "normal"}
      announce={!running}
      head={<StatusLine view={view} />}
      aside={where}
      closeLabel={tr(t, closeLabel(phase))}
      onClose={() => controller.cancel(composerKey)}
      onKeyDown={onKeyDown}
    >
      <Body view={view} />
      {phase === "ask-cloud" && <CloudQuestion composerKey={composerKey} engine={view.fallbackLabel ?? ""} />}
      {(phase === "failed" || phase === "offered") && <Choices composerKey={composerKey} view={view} />}
    </Strip>
  );
}
