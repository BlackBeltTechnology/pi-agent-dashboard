/**
 * `composer-context-group` claim: the same OBS state beside Flows and Quota, with
 * the current scene and record / virtual-camera toggles. Shown only while this
 * caller has live data of an instance; never disabled while the session streams.
 * Acts on the instance picked in the chip popover while it has live data, else on
 * the first one that has. See change: add-app-bar-status-slot (D10).
 */
import { ComposerContextGroup, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiRecordCircle, mdiWebcam } from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import { type MessageKey, tr } from "../messages.js";
import { useObsAction } from "./ObsAppBarChip.js";
import { CUE, obsCue } from "./obs-cue.js";
import { isRunning, useObsStatus } from "./obs-status-store.js";

const iconBtn =
  "focus-ring inline-flex size-6 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-50";

export function ObsContextGroup(): React.ReactElement | null {
  const t = useT();
  const s = (k: MessageKey, v?: Record<string, string | number>) => tr(t, k, v);
  const { instances, selectedId } = useObsStatus();
  const withLive = instances.filter((i) => i.live && !i.liveError && isRunning(i));
  const status = withLive.find((i) => i.id === selectedId) ?? withLive[0];
  const { busy, error, run } = useObsAction(status?.id);
  if (!status?.live) return null;

  const { live } = status;
  const cue = CUE[obsCue(status)];
  const scene = live.current ?? live.currentScene;
  const text = [instances.length > 1 ? status.id : null, s(cue.key), scene].filter(Boolean).join(" · ");

  return (
    <ComposerContextGroup label="OBS" testId="obs-context-group">
      <span className="inline-flex min-w-0 items-center gap-1 text-xs" data-testid="obs-context-state">
        <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${cue.tone === "active" ? "bg-[var(--severity-error-fg)]" : "bg-[var(--severity-success-fg)]"}`} />
        <span className="truncate">{text}</span>
      </span>
      <button
        type="button"
        data-testid="obs-context-record"
        aria-label={s("record")}
        title={live.recording ? s("stopRecord") : s("record")}
        aria-pressed={live.recording === true}
        disabled={busy}
        className={`${iconBtn} aria-pressed:text-[var(--severity-error-fg)]`}
        onClick={() => void run("record", { on: !live.recording })}
      >
        <Icon path={mdiRecordCircle} size={0.6} />
      </button>
      <button
        type="button"
        data-testid="obs-context-virtualcam"
        aria-label={s("virtualCam")}
        title={s("virtualCam")}
        aria-pressed={live.virtualCam === true}
        disabled={busy}
        className={`${iconBtn} aria-pressed:text-[var(--accent-text)]`}
        onClick={() => void run("virtualcam", { on: !live.virtualCam })}
      >
        <Icon path={mdiWebcam} size={0.6} />
      </button>
      {error && (
        <span role="alert" className="text-xs text-[var(--severity-error-fg)]">
          {s("error", { error })}
        </span>
      )}
    </ComposerContextGroup>
  );
}
