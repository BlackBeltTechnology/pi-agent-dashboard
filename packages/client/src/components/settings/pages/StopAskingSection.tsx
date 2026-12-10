/**
 * Folder access › Stop asking (YOLO): "Where" + "For how long" + Start, or, while running, ONE row
 * "Not asking in <folder>" with start/end times, the countdown pill and Stop now. No way to add time.
 * Folder settings passes `fixedCwd`: no Where picker, applies to that folder only. YOLO always ends by
 * itself (<= 1 hour); sudo and other folders still ask.
 * "Where" is a picker button + menu over today's roots ladder, then "Every folder" (unscoped); see change: settings-hotfix (5.4).
 * See change: redesign-settings-ux-and-onboarding (task 13.4, spec access-settings-tab, mock 2026-12-01-settings-folder-access).
 */
import { mdiCheck, mdiChevronDown, mdiTimerSandEmpty } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useRef, useState } from "react";
import { activateYolo, endYolo, fetchYoloRoots } from "../../../lib/access-grants/access-prompts-api.js";
import { remainingMs, yoloStatus } from "../../../lib/access-grants/yolo-status.js";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { fetchPiTrustMirrorConfig } from "../../../lib/pi-trust-mirror/pi-trust-mirror-api.js";
import { useLiveYoloSession } from "../../access-grant/YoloIndicators.js";
import { YoloCountdownPill } from "../../access-grant/YoloSessionPill.js";
import { BTN, BTN_PRIMARY, CONTROL, ItemRow, Row, Section } from "../kit/index.js";
import { leafName } from "./FolderAccessData.js";

const GLOBAL = "\u0000global";
const durationLabel = (m: number) => (m % 60 === 0 ? (m === 60 ? "1 hour" : `${m / 60} hours`) : `${m} min`);
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** "Where": a button showing the chosen folder; its menu lists today's roots (answer order) then "Every folder". */
function WherePicker({ roots, chosen, disabled, onChoose }: { roots: string[]; chosen: string; disabled: boolean; onChoose: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", out);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", out); document.removeEventListener("keydown", esc); };
  }, [open]);
  const label = chosen === "" ? i18nT("settings.stopAskingSection.chooseWhere", undefined, "Choose where")
    : chosen === GLOBAL ? i18nT("settings.stopAskingSection.everyFolder", undefined, "Every folder")
    : leafName(chosen);
  const item = "flex min-h-[32px] w-full items-center gap-2 px-3 text-left text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]";
  const check = (on: boolean) => <span className="inline-flex w-4 shrink-0 justify-center" aria-hidden>{on && <Icon path={mdiCheck} size={0.6} />}</span>;
  const pick = (v: string) => { setOpen(false); onChoose(v); };
  return (
    <span ref={ref} className="relative inline-flex">
      <button type="button" data-testid="yolo-where" aria-label={`${i18nT("settings.stopAskingSection.where", undefined, "Where")}: ${label}`} aria-haspopup="menu" aria-expanded={open}
        disabled={disabled} onClick={() => setOpen(!open)} className={`${CONTROL} inline-flex w-44 items-center justify-between gap-2 text-left`}>
        <span className="truncate">{label}</span>
        <Icon path={mdiChevronDown} size={0.7} aria-hidden className="shrink-0" />
      </button>
      {open && (
        <span role="menu" aria-label={i18nT("settings.stopAskingSection.where", undefined, "Where")} data-testid="yolo-where-menu" className="absolute left-0 top-full z-40 mt-1 flex min-w-full flex-col rounded-md border border-[var(--border-primary)] bg-[var(--bg-tertiary)] py-1 shadow-lg">
          {roots.map((r) => (
            <button key={r} type="button" role="menuitemradio" aria-checked={chosen === r} data-testid="yolo-where-option" data-path={r} className={item} onClick={() => pick(r)}>
              {check(chosen === r)}<span className="truncate">{leafName(r)}</span>
            </button>
          ))}
          <button type="button" role="menuitemradio" aria-checked={chosen === GLOBAL} data-testid="yolo-where-every" className={item} onClick={() => pick(GLOBAL)}>
            {check(chosen === GLOBAL)}<span>{i18nT("settings.stopAskingSection.everyFolder", undefined, "Every folder")}</span>
          </button>
        </span>
      )}
    </span>
  );
}

export function StopAskingSection({ base, fixedCwd, durations, available }: {
  /** Folder whose ladder of roots is offered (the selected session's cwd in Settings). */
  base?: string;
  /** Folder settings: this folder only; Where is not offered. */
  fixedCwd?: string;
  durations: number[];
  available: boolean;
}) {
  const { session, now } = useLiveYoloSession();
  const offerBase = fixedCwd ?? base;
  const [roots, setRoots] = useState<string[]>([]);
  const [where, setWhere] = useState<string | null>(null);
  const [minutes, setMinutes] = useState<number | null>(null);
  const [trustOn, setTrustOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setWhere(null);
    if (!offerBase) { setRoots([]); return; }
    void fetchYoloRoots(offerBase).then((res) => { if (live) setRoots(res.ok && res.data ? res.data.roots : []); }).catch(() => { if (live) setRoots([]); });
    return () => { live = false; };
  }, [offerBase]);
  useEffect(() => {
    let live = true;
    void fetchPiTrustMirrorConfig().then((c) => { if (live) setTrustOn(c.sources.yolo); }).catch(() => {});
    return () => { live = false; };
  }, []);

  const refresh = () => yoloStatus.refresh();
  const act = async (run: () => Promise<{ ok: boolean; status: number; error?: string }>) => {
    setBusy(true);
    setError(null);
    try {
      const res = await run();
      if (!res.ok) setError(res.error ?? `HTTP ${res.status}`);
      await refresh();
    } catch (err) {
      setError(String((err as Error)?.message ?? err));
    } finally {
      setBusy(false);
    }
  };

  const length = minutes ?? durations[0] ?? 15;
  // Where starts on the project (first offered root), never on Global.
  const chosen = fixedCwd ? (roots[0] ?? fixedCwd) : (where ?? roots[0] ?? "");
  const isGlobal = chosen === GLOBAL;
  const ready = available && chosen !== "" && durations.length > 0;
  const start = () => void act(() => (isGlobal
    ? activateYolo({ durationMinutes: length, unscoped: true })
    : activateYolo({ durationMinutes: length, base: offerBase ?? chosen, root: chosen })));

  const trustNote = trustOn ? i18nT("yolo.piTrustDisclosure", undefined, "These folders are also trusted in pi until it ends.") : null;
  const note = isGlobal
    ? [i18nT("yolo.globalWarn", undefined, "Every folder pi can reach stops asking until the time ends."), trustNote].filter(Boolean).join(" ")
    : trustNote ?? undefined;

  return (
    <Section title={i18nT("settings.stopAskingSection.stopAsking", undefined, "Stop asking")} testId="yolo"
      help="For a set time, pi stops asking before it uses files in the folder you pick. Sudo and other folders still ask. It ends by itself.">
      {session ? (
        <ItemRow testId="yolo-running" icon={mdiTimerSandEmpty}
          title={session.unscoped ? "Not asking in any folder" : `Not asking in ${session.roots.map((r) => leafName(r.path)).join(", ")}`}
          meta={session.expiresAt === null ? `Started ${clock(session.activatedAt)} · until the server stops` : `Started ${clock(session.activatedAt)} · ends ${clock(session.expiresAt)}`}
          status={<YoloCountdownPill ms={remainingMs(session, now)} />}
          action={<button type="button" className={BTN_PRIMARY} data-testid="yolo-stop" disabled={busy} onClick={() => void act(endYolo)}>Stop now</button>} />
      ) : (
        <Row label="Stop asking for a while" testId="yolo-start" note={note} noteTone={isGlobal ? "warning" : "muted"}>
          {!fixedCwd && (
            <WherePicker roots={roots} chosen={chosen} disabled={!available || busy} onChoose={setWhere} />
          )}
          <select aria-label={i18nT("settings.stopAskingSection.forHowLong", undefined, "For how long")} data-testid="yolo-length" className={`${CONTROL} w-28`} disabled={!available || busy} value={length} onChange={(e) => setMinutes(Number(e.target.value))}>
            {durations.map((m) => <option key={m} value={m}>{durationLabel(m)}</option>)}
          </select>
          <button type="button" className={BTN} data-testid="yolo-go" disabled={!ready || busy} onClick={start}>{i18nT("settings.stopAskingSection.start", undefined, "Start")}</button>
        </Row>
      )}
      {!available && !session && (
        <div data-testid="yolo-unavailable-reason" className="text-[12px] text-[var(--severity-warning-fg)]">
          Not available while the host check only reports. Stop asking answers prompts, which need the host check to enforce.
        </div>
      )}
      {error && <div role="alert" data-testid="yolo-error" className="text-[12px] text-[var(--severity-error-fg)]">Stop asking failed: {error}</div>}
    </Section>
  );
}
