import { useEffect, useState } from "react";
import { useRoute, useSearchParams } from "wouter";
import { useI18n } from "../../lib/i18n/i18n.js";
import { BTN } from "../settings/kit/index.js";
import { SetupFlow } from "../setup/SetupFlow.js";
import { isSetupFinished, parseSetupStep } from "../setup/setup-model.js";
import { type SetupState, useSetupState } from "../setup/useSetupState.js";

export interface LandingPageProps {
  /** Router navigation function (e.g. wouter's navigate). Its presence turns the setup on. */
  navigate?: (to: string) => void;
}

/**
 * "Skip setup" hides the setup for the rest of THIS visit (a page load): module state, so leaving to a
 * session and coming back keeps it hidden, while a reload shows it again. Never stored.
 * See change: redesign-settings-ux-and-onboarding (task 17.1).
 */
let skippedThisVisit = false;

/** Test seam: a new visit. */
export function resetSetupSkip(): void {
  skippedThisVisit = false;
}

function Placeholder({ text }: { text?: string }) {
  return (
    <div className="flex-1 flex items-center justify-center text-[var(--text-tertiary)]">
      <div className="text-center">
        <div className="text-6xl mb-4 text-[var(--accent-primary)] opacity-50">π</div>
        {text && <p className="text-sm">{text}</p>}
      </div>
    </div>
  );
}

/** The greeting (π, welcome, hint) + the setup steps, inside the full dashboard. */
function SetupStart({ state, navigate, onSkip }: { state: SetupState; navigate: (to: string) => void; onSkip: () => void }) {
  const { t } = useI18n();
  const [search] = useSearchParams();
  return (
    <div className="flex-1 overflow-auto" data-testid="setup-start-page">
      <div className="flex justify-end px-4 pt-3">
        <button type="button" className={BTN} data-testid="setup-skip-all" onClick={onSkip}>
          {t("landing.skipSetup", undefined, "Skip setup")}
        </button>
      </div>
      <div className="text-center">
        <div className="mb-2 text-6xl text-[var(--accent-primary)] opacity-50" aria-hidden="true">π</div>
        <div className="text-lg font-semibold text-[var(--text-primary)]">{t("landing.welcome", undefined, "Welcome to pi-dashboard")}</div>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">{t("landing.stepsHint", undefined, "A few quick steps to get your first session running.")}</p>
      </div>
      <SetupFlow state={state} initialStep={parseSetupStep(search.get("setup"))} navigate={navigate} />
    </div>
  );
}

/**
 * The start page. While setup is unfinished (and not skipped this visit) it shows the greeting and the
 * setup steps; `/setup` always does. Whether to show is decided once, when the live state first loads,
 * so finishing a step never pulls the flow away before Ready.
 * See change: redesign-settings-ux-and-onboarding (tasks 17.1, 17.3).
 */
export function LandingPage({ navigate }: LandingPageProps = {}) {
  const { t } = useI18n();
  const [onSetupRoute] = useRoute("/setup");
  const [search] = useSearchParams();
  // A search link `/?setup=<step>` always opens that step, even when setup is finished.
  const deepLink = parseSetupStep(search.get("setup")) !== null;
  const [skipped, setSkipped] = useState(skippedThisVisit);
  const probe = useSetupState();
  // Latched at first load: true = show the setup for the life of this page.
  const [show, setShow] = useState<boolean | null>(null);
  useEffect(() => {
    if (show === null && !probe.loading) setShow(onSetupRoute || deepLink || !isSetupFinished(probe.done));
  }, [show, probe.loading, probe.done, onSetupRoute, deepLink]);

  // No navigation context (stories, bare tests): the original minimal placeholder.
  if (!navigate) return <Placeholder text={t("landing.selectSession", undefined, "Select a session to get started")} />;
  if (!show || (skipped && !onSetupRoute && !deepLink)) {
    return <Placeholder text={show === null ? undefined : t("landing.selectSession", undefined, "Select a session to get started")} />;
  }
  return (
    <SetupStart
      state={probe}
      navigate={navigate}
      onSkip={() => {
        skippedThisVisit = true;
        setSkipped(true);
        if (onSetupRoute) navigate("/");
      }}
    />
  );
}
