/** Mic button in the composer toolbar; renders the live strip into the region above the composer. See change: add-dictation-plugin. */
import { useSessionState, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { ComposerKeyEvent, SlotPropsMap } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import { mdiLoading, mdiMicrophone, mdiMicrophoneOff } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "wouter";
import { type MessageKey, tr } from "../messages.js";
import type { AudioSource } from "./capture/source.js";
import type { Unavailable } from "./choice.js";
import type { DictationPhase, DictationView } from "./dictation.js";
import type { ClientEngine } from "./engines/index.js";
import { LiveStrip, Strip } from "./LiveStrip.js";
import { languageName } from "./language-name.js";
import { matchesShortcut, parseShortcut } from "./shortcut.js";
import { useDictation } from "./useDictation.js";

const WHY: Record<Unavailable, MessageKey> = {
  "insecure-context": "whyInsecure",
  unsupported: "whyUnsupported",
  "blocked-by-app": "whyBlockedByApp",
  "no-access": "whyNoAccess",
  language: "whyLanguage",
  "needs-key": "whyNeedsKey",
  "store-locked": "whyStoreLocked",
  "needs-install": "whyNeedsInstall",
  installing: "whyInstalling",
  "install-failed": "whyInstallFailed",
  "server-unreachable": "whyServerUnreachable",
  "engine-error": "whyEngineError",
  checking: "whyChecking",
};
/** Reasons the settings page can change. */
const SETTINGS_HELP = new Set<Unavailable>(["language", "needs-key", "store-locked", "needs-install", "installing", "install-failed", "engine-error"]);

const FOLDER = "folder:";
type T = ReturnType<typeof useT>;

const ACTIVE: readonly DictationPhase[] = ["starting", "recording", "finishing"];

const ANNOUNCE: Partial<Record<DictationPhase, MessageKey>> = { starting: "starting", recording: "announceRecording", finishing: "finishing" };

export type MicControlProps = Omit<SlotPropsMap["composer-toolbar-action"], "pluginContext"> & {
  engines?: readonly ClientEngine[];
  sources?: readonly AudioSource[];
};

type Key = Pick<ComposerKeyEvent, "key" | "code" | "ctrlKey" | "altKey" | "metaKey" | "shiftKey" | "repeat" | "isComposing">;

/** How the button looks and reads in a state; `off` is the reason it cannot be used. */
function appearance(t: T, phase: DictationPhase | undefined, off: string | null, shortcut: string) {
  if (off) return { label: off, disabled: true, icon: mdiMicrophoneOff };
  switch (phase) {
    case "starting":
      return { label: tr(t, "stopAndInsert", { shortcut }), disabled: false, icon: mdiLoading };
    case "recording":
      return { label: tr(t, "stopAndInsert", { shortcut }), disabled: false, icon: mdiMicrophone };
    case "finishing":
      return { label: tr(t, "finishing"), disabled: true, icon: mdiLoading };
    case "failed":
    case "ask-cloud":
    case "offered":
      return { label: tr(t, "decideFirst"), disabled: true, icon: mdiMicrophone };
    default:
      return { label: tr(t, "dictate", { shortcut }), disabled: false, icon: mdiMicrophone };
  }
}

const TONE = {
  recording: "border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] px-3 text-[var(--severity-error-fg)]",
  disabled: "cursor-not-allowed border-transparent text-[var(--text-secondary)] opacity-60",
  normal: "border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
};

/** Why the microphone cannot be used, and where to change that. */
function Explanation({ off, reason, onClose }: { off: Unavailable; reason: string; onClose: () => void }) {
  const t = useT();
  return (
    <Strip phase="unavailable" tone="normal" announce head={reason} closeLabel={tr(t, "close")} onClose={onClose}>
      {SETTINGS_HELP.has(off) && (
        <p className="m-0 pb-1 text-xs">
          <Link href="/settings/plugins/dictation" className="focus-ring rounded text-[var(--link)] underline">
            {tr(t, "openSettings")}
          </Link>
        </p>
      )}
    </Strip>
  );
}

/** Folder name and git branch of the composer: hint words, if the user wants them. */
function useContextWords(composerKey: string, sessionId: string | undefined): (string | undefined)[] {
  const session = useSessionState(sessionId ?? "");
  const cwd = session?.cwd ?? (composerKey.startsWith(FOLDER) ? composerKey.slice(FOLDER.length) : undefined);
  return [cwd?.split(/[\\/]/).filter(Boolean).at(-1), session?.gitBranch];
}

/** Offer keys to `handle` from the text field (through the composer) and from our own elements. */
function useKeys(composer: MicControlProps["composer"], handle: (key: Key) => boolean) {
  const latest = useRef(handle);
  latest.current = handle;
  useEffect(() => composer.onKey((event) => latest.current(event)), [composer]);
  return (event: KeyboardEvent) => {
    const { key, code, ctrlKey, altKey, metaKey, shiftKey, repeat } = event;
    if (!handle({ key, code, ctrlKey, altKey, metaKey, shiftKey, repeat, isComposing: event.nativeEvent.isComposing })) return;
    event.preventDefault();
    event.stopPropagation();
  };
}

/** A delivered dictation with nothing to report needs no strip. */
const hasContent = (view: DictationView) => view.phase !== "done" || view.notices.length > 0;
/** Nothing is under way or undecided, so whether dictation is available matters. */
const isIdle = (phase: DictationPhase | undefined) => phase === undefined || phase === "done" || phase === "mic-failed";

function tone(recording: boolean, disabled: boolean): string {
  if (recording) return TONE.recording;
  return disabled ? TONE.disabled : TONE.normal;
}

export function MicControl({ composerKey, sessionId, composer, aboveComposer, engines, sources }: MicControlProps) {
  const t = useT();
  const context = useContextWords(composerKey, sessionId);
  const { config, choice, unavailable, view, toggle, cancel, recheck } = useDictation({ composerKey, composer, context, engines, sources });
  const [explaining, setExplaining] = useState(false);
  const phase = view?.phase;
  const active = phase !== undefined && ACTIVE.includes(phase);
  // A dictation under way or undecided is never "unavailable", whatever the server says meanwhile.
  const off = isIdle(phase) ? unavailable : null;
  useEffect(() => {
    if (!off) setExplaining(false);
  }, [off]);

  const press = () => {
    if (!off) return toggle();
    setExplaining((open) => !open);
    recheck();
  };
  const shortcut = parseShortcut(config.shortcut);
  /** True = used. Esc is ours only while a dictation runs; it must not reach the agent's Stop. */
  const onKeyDown = useKeys(composer, (event) => {
    if (event.isComposing) return false;
    if (event.key === "Escape" && active) {
      cancel();
      return true;
    }
    if (!matchesShortcut(shortcut, event)) return false;
    if (!event.repeat) press();
    return true;
  });

  const reason = off && tr(t, WHY[off], { engine: choice.engine.descriptor.label, language: languageName(choice.language) });
  const { label, disabled, icon } = appearance(t, phase, reason, config.shortcut);
  const recording = phase === "recording";

  const strip =
    off && reason && explaining ? (
      <Explanation off={off} reason={reason} onClose={() => setExplaining(false)} />
    ) : (
      view && hasContent(view) && <LiveStrip composerKey={composerKey} view={view} onKeyDown={onKeyDown} />
    );

  return (
    <>
      <button
        type="button"
        data-testid="dictation-mic"
        data-phase={off ? "unavailable" : (phase ?? "idle")}
        aria-label={label}
        title={label}
        aria-pressed={recording}
        aria-disabled={disabled || undefined}
        // Keep the textarea focused, so its keys keep working while recording.
        onMouseDown={(e) => e.preventDefault()}
        onClick={press}
        onKeyDown={onKeyDown}
        className={`focus-ring mr-1.5 inline-flex items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold ${tone(recording, disabled)}`}
      >
        <Icon path={icon} size={0.8} className={icon === mdiLoading ? "motion-safe:animate-spin" : undefined} aria-hidden="true" />
        {recording && tr(t, "done")}
      </button>
      <Announcer phase={phase} inserted={phase === "done" && Boolean(view?.text)} />
      {aboveComposer && createPortal(strip, aboveComposer)}
    </>
  );
}

/** Says the states of a running dictation and how it ended; problems are announced by the strip. The live text is not read out. */
function Announcer({ phase, inserted }: { phase: DictationPhase | undefined; inserted: boolean }) {
  const t = useT();
  const previous = useRef<DictationPhase | undefined>(undefined);
  const wasActive = previous.current !== undefined && ACTIVE.includes(previous.current);
  useEffect(() => {
    previous.current = phase;
  }, [phase]);
  const key = phase ? ANNOUNCE[phase] : undefined;
  const text = key ? tr(t, key) : inserted ? tr(t, "announceInserted") : !phase && wasActive ? tr(t, "announceCancelled") : "";
  return <span role="status" className="sr-only">{text}</span>;
}
