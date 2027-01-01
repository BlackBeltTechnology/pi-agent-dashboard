/**
 * `app-bar-status` claim: one chip for every provisioned OBS, and its popover
 * (instance picker, scene switch, record and virtual-camera toggles, "Open OBS
 * panel"). Renders nothing without a provisioned OBS. Controls need operate
 * authority and live data; otherwise they are disabled and the reason is shown.
 * See change: add-app-bar-status-slot (D6, D10).
 */
import { AppBarChip, useT, useUiPrimitive } from "@blackbelt-technology/dashboard-plugin-runtime";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { mdiBroadcast, mdiOpenInNew, mdiRecordCircle, mdiWebcam } from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { type MessageKey, tr } from "../messages.js";
import type { InstanceStatus } from "./api.js";
import { CUE, leadingCue, obsCue } from "./obs-cue.js";
import { isRunning, type ObsAction, obsStatusStore, useObsStatus } from "./obs-status-store.js";

const field = "min-w-0 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] px-1 py-0.5 text-[var(--text-primary)] focus-ring disabled:opacity-50";
const toggle = "focus-ring flex flex-1 items-center justify-center gap-1 rounded border px-1.5 py-1 hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-50";
const toggleOff = "border-[var(--border-subtle)]";

/** Sends one control; `busy` while it runs, `error` is its failure code. */
export function useObsAction(id: string | undefined) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(
    async (action: ObsAction, body: Record<string, unknown>) => {
      if (!id) return;
      setBusy(true);
      setError(await obsStatusStore().act(id, action, body));
      setBusy(false);
    },
    [id],
  );
  return { busy, error, run };
}

/** Why the controls are disabled; `null` = they are enabled. */
function disabledReason(status: InstanceStatus, observer: boolean): { key: MessageKey; vars?: Record<string, string> } | null {
  if (status.state === "blocked") return { key: "blocked" };
  if (!isRunning(status)) return { key: "notHealthy", vars: { state: status.state } };
  if (observer) return { key: "controlsNeedOperate" };
  if (status.live && !status.liveError) return null;
  if (status.liveError === "auth-failed") return { key: "authRejected" };
  return status.liveError ? { key: "error", vars: { error: status.liveError } } : { key: "loading" };
}

export function ObsAppBarChip(): React.ReactElement | null {
  const t = useT();
  const s = (k: MessageKey, v?: Record<string, string | number>) => tr(t, k, v);
  const Popover = useUiPrimitive(UI_PRIMITIVE_KEYS.popover);
  const { instances, observer, selectedId } = useObsStatus();
  const chipRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const dismiss = useCallback(() => setOpen(false), []);

  const lead = leadingCue(instances);
  if (!lead) return null;
  const selected = instances.find((i) => i.id === selectedId) ?? instances[0];
  const cue = s(CUE[lead.cue].key);

  return (
    <>
      <AppBarChip
        ref={chipRef}
        testId="obs-app-bar-chip"
        icon={mdiBroadcast}
        tone={CUE[lead.cue].tone}
        label={instances.length > 1 ? s("chipLabelNamed", { id: lead.instance.id, cue }) : s("chipLabel", { cue })}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      />
      {open && chipRef.current && (
        <Popover anchorEl={chipRef.current} onDismiss={dismiss}>
          <ObsPopover
            instances={instances}
            status={selected}
            observer={observer}
            s={s}
            onClose={() => {
              setOpen(false);
              chipRef.current?.focus();
            }}
          />
        </Popover>
      )}
    </>
  );
}

function ObsPopover({
  instances,
  status,
  observer,
  s,
  onClose,
}: {
  instances: InstanceStatus[];
  status: InstanceStatus;
  observer: boolean;
  s: (k: MessageKey, v?: Record<string, string | number>) => string;
  onClose: () => void;
}): React.ReactElement {
  const [, navigate] = useLocation();
  const ref = useRef<HTMLDivElement>(null);
  const { busy, error, run } = useObsAction(status.id);
  const reason = disabledReason(status, observer);
  const live = reason ? undefined : status.live;
  const disabled = !live || busy;
  const scenes = live?.scenes ?? [];
  const current = live?.current ?? live?.currentScene ?? "";

  useEffect(() => {
    // The popover is `visibility: hidden` until it is positioned, and a hidden control cannot take focus.
    const frame = requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>("select:enabled, button:enabled")?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div
      ref={ref}
      data-testid="obs-app-bar-popover"
      className="w-64 rounded border border-[var(--border-secondary)] bg-[var(--bg-primary)] p-2 text-xs text-[var(--text-primary)] shadow-lg"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="min-w-0 truncate font-semibold">OBS · {status.id}</span>
        <span className="shrink-0 text-[var(--text-secondary)]">{s(CUE[obsCue(status)].key)}</span>
      </div>
      {instances.length > 1 && (
        <label className="mb-2 flex items-center gap-2">
          <span className="shrink-0 text-[var(--text-secondary)]">{s("instance")}</span>
          <select className={field} value={status.id} onChange={(e) => obsStatusStore().select(e.target.value)}>
            {instances.map((i) => (
              <option key={i.id} value={i.id}>
                {i.id}
              </option>
            ))}
          </select>
        </label>
      )}
      {live && scenes.length > 0 && (
        <label className="mb-2 flex items-center gap-2">
          <span className="shrink-0 text-[var(--text-secondary)]">{s("scene")}</span>
          <select className={field} value={current} disabled={disabled} onChange={(e) => void run("scene", { sceneName: e.target.value })}>
            {scenes.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="mb-2 flex gap-1.5">
        <button
          type="button"
          data-testid="obs-chip-record"
          disabled={disabled}
          className={`${toggle} ${live?.recording ? "border-[var(--severity-error-border)] bg-[var(--severity-error-bg)]" : toggleOff}`}
          onClick={() => void run("record", { on: !live?.recording })}
        >
          <Icon path={mdiRecordCircle} size={0.55} /> {live?.recording ? s("stopRecord") : s("record")}
        </button>
        <button
          type="button"
          data-testid="obs-chip-virtualcam"
          disabled={disabled}
          aria-pressed={live?.virtualCam === true}
          className={`${toggle} ${live?.virtualCam ? "border-[var(--accent)] bg-[var(--accent-soft)]" : toggleOff}`}
          onClick={() => void run("virtualcam", { on: !live?.virtualCam })}
        >
          <Icon path={mdiWebcam} size={0.55} /> {s("virtualCam")}
        </button>
      </div>
      {reason && (
        <p data-testid="obs-chip-reason" className="mb-2 text-[var(--text-secondary)]">
          {s(reason.key, reason.vars)}
        </p>
      )}
      {error && (
        <p role="alert" className="mb-2 text-[var(--severity-error-fg)]">
          {s("error", { error })}
        </p>
      )}
      <button
        type="button"
        data-testid="obs-chip-open-panel"
        className="focus-ring flex w-full items-center justify-center gap-1 rounded px-1.5 py-1 text-[var(--accent-text)] hover:bg-[var(--bg-hover)]"
        onClick={() => {
          onClose();
          navigate("/obs/");
        }}
      >
        {s("openPanel")} <Icon path={mdiOpenInNew} size={0.5} />
      </button>
    </div>
  );
}
