/**
 * "Not asking · mm:ss" countdown pill + "Stop now" for a running Stop asking (YOLO) session.
 * No surface adds time to a running session; the only way to change the end is a new Stop asking
 * activation. Shown at the top of a session whose folder the session covers, and on Folder access.
 * See change: redesign-settings-ux-and-onboarding (task 13.4, spec access-grant-yolo).
 */
import { mdiTimerSandEmpty } from "@mdi/js";
import { Icon } from "@mdi/react";
import { endYolo } from "../../lib/access-grants/access-prompts-api.js";
import { formatRemaining, isCwdInYoloScope, remainingMs, type YoloStatusStore, yoloStatus } from "../../lib/access-grants/yolo-status.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { BTN } from "../settings/kit/index.js";
import { useLiveYoloSession } from "./YoloIndicators.js";

const WARN = "border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]";
const ERR = "border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] text-[var(--severity-error-fg)]";
const LOW_MS = 5 * 60_000;

/** The pill alone (countdown + SR text). `ms` null = no expiry. */
export function YoloCountdownPill({ ms }: { ms: number | null }) {
  const time = ms === null ? "∞" : formatRemaining(ms);
  const low = ms !== null && ms < LOW_MS;
  return (
    <span data-testid="not-asking-pill" data-tone={low ? "error" : "warning"} className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[12px] font-semibold ${low ? ERR : WARN}`}>
      <Icon path={mdiTimerSandEmpty} size={0.5} aria-hidden className="mr-1" />
      <span aria-hidden>{i18nT("yolo.notAsking", undefined, "Not asking")} · <span className="tabular-nums" data-testid="not-asking-time">{time}</span></span>
      <span className="sr-only">{ms === null ? i18nT("yolo.noExpiry", undefined, "no expiry") : i18nT("yolo.leftBeforeAsk", { time }, "{time} left before pi asks again")}</span>
    </span>
  );
}

/** Session-top bar: pill + Stop now, only while a live session covers `cwd`. */
export function YoloSessionBar({ cwd, store = yoloStatus }: { cwd: string | undefined; store?: YoloStatusStore }) {
  const { session, now } = useLiveYoloSession(store);
  if (!session || !isCwdInYoloScope(cwd, session)) return null;
  return (
    <div data-testid="yolo-session-bar" className="flex min-h-[36px] flex-wrap items-center gap-2 border-b border-[var(--border-primary)] px-4 py-1">
      <YoloCountdownPill ms={remainingMs(session, now)} />
      <button type="button" className={BTN} data-testid="stop-now" onClick={() => { void endYolo().then(() => store.refresh()); }}>
        {i18nT("yolo.stopNow", undefined, "Stop now")}
      </button>
    </div>
  );
}
