import { useCallback, useEffect, useState } from "react";
import { getApiBase } from "../../lib/api/api-context.js";
import { randomUuid } from "../../lib/util/random-uuid.js";
import { BTN, BTN_PRIMARY } from "../settings/kit/index.js";
import { type PresetId, presetFromConfig, presetToPartial, signInConfigured } from "../settings/trust-presets.js";
import { FolderStep } from "./FolderStep.js";
import { ModelStep } from "./ModelStep.js";
import { PhoneStep } from "./PhoneStep.js";
import { ProviderStep } from "./ProviderStep.js";
import { ReadyStep } from "./ReadyStep.js";
import { SetupIndicator } from "./SetupIndicator.js";
import { openingStep, readSetupMemory, writeSetupMemory } from "./setup-memory.js";
import { buildStepPlan, type SetupStepId } from "./setup-model.js";
import { QUIET_BTN } from "./setup-ui.js";
import type { SetupState } from "./useSetupState.js";
import { useTunnelActive } from "./useTunnelActive.js";
import { SignInNotice, WelcomeStep } from "./WelcomeStep.js";

type Restart = "none" | "offer" | "restarting";

/** `POST /api/restart`: the existing restart action. A socket closed on exit means it is under way. */
async function restartServer(): Promise<void> {
  try {
    await fetch(`${getApiBase()}/api/restart`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestId: randomUuid() }),
    });
  } catch {
    // the server exits ~200 ms after the ack
  }
}

/**
 * The first-run setup: one column, one step at a time, resumable. All step state is derived live from
 * existing state; only skips + the last step are remembered per device (`setup-memory`, D18 settings-fixes-r2). Rendered by the start page and at `/setup`.
 * See change: redesign-settings-ux-and-onboarding (tasks 17.1-17.6; design A5).
 */
export function SetupFlow({ state, initialStep, navigate }: {
  /** Live derived state (`useSetupState()`); the owner keeps it so the flow can outlive "finished". */
  state: SetupState;
  /** `?setup=<stepId>` deep link; absent = the next step from live state. */
  initialStep?: SetupStepId | null;
  navigate: (to: string) => void;
}) {
  const { done, config } = state;
  const [step, setStep] = useState<SetupStepId | null>(null);
  const [preset, setPreset] = useState<PresetId>("local");
  const [providerSkipped, setProviderSkipped] = useState(() => readSetupMemory().providerSkipped);
  const [restart, setRestart] = useState<Restart>("none");
  const [signInNotice, setSignInNotice] = useState(false);
  const [pairedLabel, setPairedLabel] = useState<string | null>(null);
  const [addedFolder, setAddedFolder] = useState<{ path: string; trust: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const tunnelOn = useTunnelActive(preset === "anywhere");

  // Open once the live state is in: the deep link, else the first counted step not done.
  useEffect(() => {
    if (step !== null || state.loading || !config) return;
    setPreset(presetFromConfig(config));
    setStep(initialStep ?? openingStep(done, readSetupMemory()));
  }, [step, state.loading, config, done, initialStep]);

  // Remember where the user is; a done provider step clears its skip (derived state wins).
  useEffect(() => {
    if (step !== null) writeSetupMemory({ lastStep: step });
  }, [step]);
  useEffect(() => {
    if (done.provider && providerSkipped) {
      setProviderSkipped(false);
      writeSetupMemory({ providerSkipped: false });
    }
  }, [done.provider, providerSkipped]);

  const onPaired = useCallback((label: string) => setPairedLabel(label), []);

  if (step === null) {
    return <div data-testid="setup-page" aria-busy="true" className="mx-auto w-full max-w-[560px] px-5 py-8 text-[13px] text-[var(--text-secondary)]">Loading setup…</div>;
  }

  const plan = buildStepPlan(preset);
  const i = plan.indexOf(step);
  const go = (to: SetupStepId) => setStep(to);
  const next = () => go(plan[Math.min(i + 1, plan.length - 1)]);
  const back = () => go(plan[Math.max(i - 1, 0)]);
  const folderDone = done.folder || addedFolder !== null;

  /** Welcome Continue: write the preset only when it differs from the saved config. */
  const continueWelcome = async () => {
    if (!config) return;
    const saved = presetFromConfig(config);
    if (preset === saved) return next();
    setBusy(true);
    const partial: Record<string, unknown> = { ...presetToPartial(preset) };
    const noSignIn = preset === "anywhere" && !signInConfigured(config);
    // "From anywhere" without sign-in keeps the tunnel off; its other keys are still written.
    if (noSignIn) partial.tunnel = { enabled: false };
    const ok = await state.saveConfig(partial);
    setBusy(false);
    if (!ok) return;
    setSignInNotice(noSignIn);
    const newHost = (partial.bindHost as string | undefined) ?? config.bindHost ?? "127.0.0.1";
    if (newHost !== (config.bindHost ?? "127.0.0.1")) setRestart("offer");
    else next();
  };

  const restartNow = async () => {
    setBusy(true);
    await restartServer();
    setBusy(false);
    setRestart("restarting");
    next();
  };

  const gate: Record<SetupStepId, boolean> = {
    welcome: !busy,
    provider: done.provider,
    model: done.model,
    folder: folderDone,
    phone: pairedLabel !== null,
    ready: false,
  };

  const body = {
    welcome: (
      <WelcomeStep
        preset={preset}
        onPick={(p) => { setPreset(p); setRestart("none"); setSignInNotice(false); }}
        signInNotice={signInNotice}
        restartNote={restart === "offer"}
        onSetUpSignIn={() => navigate("/settings/remote-access")}
      />
    ),
    provider: (
      <>
        {signInNotice && <div className="mb-4 -mt-2"><SignInNotice onSetUpSignIn={() => navigate("/settings/remote-access")} /></div>}
        <ProviderStep state={state} />
      </>
    ),
    model: <ModelStep state={state} />,
    folder: <FolderStep state={state} onNotNow={() => go("ready")} onAdded={(path, trust) => setAddedFolder({ path, trust })} />,
    phone: (
      <PhoneStep
        anywhere={preset === "anywhere"}
        tunnelOn={tunnelOn}
        awaitingRestart={restart === "restarting"}
        onPairLater={() => { writeSetupMemory({ phoneSkipped: true }); go("ready"); }}
        onPaired={onPaired}
      />
    ),
    ready: (
      <ReadyStep
        state={state}
        preset={preset}
        providerSkipped={providerSkipped}
        addedFolder={addedFolder}
        pairedLabel={pairedLabel}
        tunnelOn={tunnelOn}
        onGo={go}
      />
    ),
  }[step];

  return (
    <div className="mx-auto w-full max-w-[560px] px-5 py-8" data-testid="setup-page">
      <SetupIndicator plan={plan} step={step} done={{ ...done, folder: folderDone }} providerSkipped={providerSkipped} />
      {body}
      {step !== "ready" && (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          {i > 0 && <button type="button" className={BTN} onClick={back} data-testid="setup-back">Back</button>}
          <span className="flex-1" />
          {step === "provider" && !done.provider && (
            <button
              type="button"
              className={QUIET_BTN}
              data-testid="setup-skip"
              onClick={() => { setProviderSkipped(true); writeSetupMemory({ providerSkipped: true }); go("folder"); }}
            >
              Skip for now
            </button>
          )}
          {step === "welcome" && restart === "offer" ? (
            <button type="button" className={BTN_PRIMARY} onClick={() => void restartNow()} disabled={busy} data-testid="setup-restart">Restart now</button>
          ) : (
            <button
              type="button"
              className={`${BTN_PRIMARY} disabled:opacity-50`}
              disabled={!gate[step]}
              onClick={() => (step === "welcome" ? void continueWelcome() : next())}
              data-testid="setup-continue"
            >
              Continue
            </button>
          )}
        </div>
      )}
      {step === "ready" && i > 0 && (
        <div className="mt-4"><button type="button" className={BTN} onClick={back} data-testid="setup-back">Back</button></div>
      )}
    </div>
  );
}
