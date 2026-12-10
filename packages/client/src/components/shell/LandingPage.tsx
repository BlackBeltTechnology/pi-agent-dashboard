import { lazy, Suspense, useEffect, useState } from "react";
import { useRoute, useSearchParams } from "wouter";
import { useMobile } from "../../hooks/useMobile.js";
import { useI18n } from "../../lib/i18n/i18n.js";
import { BTN } from "../settings/kit/index.js";
import { isSetupFinished, parseSetupStep } from "../setup/setup-model.js";
import { readSetupMemory, writeSetupMemory } from "../setup/setup-memory.js";
import { type SetupState, useSetupState } from "../setup/useSetupState.js";

// The setup flow (provider auth, model selector, settings kit) loads on demand: keeps it off the
// landing entry chunk (mdi-chunk-size cap). See change: redesign-settings-ux-and-onboarding.
const SetupFlow = lazy(() => import("../setup/SetupFlow.js").then((m) => ({ default: m.SetupFlow })));

export interface LandingPageProps {
  /** Router navigation function (e.g. wouter's navigate). Its presence turns the setup on. */
  navigate?: (to: string, opts?: { replace?: boolean }) => void;
  /** True when rendered as the frozen underlay of a route-backed overlay (Settings): no Skip/list buttons behind the scrim. */
  frozen?: boolean;
}

/**
 * "Skip setup" is remembered per device (`setup-memory`, key `pi-dashboard.setup.v1`): the start page and the
 * phone `/` → `/setup` redirect stay away across reloads and new tabs. `/setup` and `?setup=<step>` still show it.
 * See change: settings-fixes-r2 (design D18).
 */

/** Phone: the user opened the session list from the setup page, so `/` stays the list for this visit. */
let phoneListRequested = false;

/** Test seam: a new visit (the stored skip survives; use `clearSetupMemory` to forget it). */
export function resetSetupSkip(): void {
  phoneListRequested = false;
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
function SetupStart({ state, navigate, onSkip, frozen }: { state: SetupState; navigate: (to: string) => void; onSkip: () => void; frozen?: boolean }) {
  const { t } = useI18n();
  const [search] = useSearchParams();
  const phone = useMobile();
  return (
    <div className="flex-1 overflow-auto" data-testid="setup-start-page">
      <div className={`flex items-center justify-end gap-2 px-4 pt-3${frozen ? " invisible" : ""}`}>
        {phone && (
          <button
            type="button"
            className={`${BTN} mr-auto`}
            data-testid="setup-open-list"
            onClick={() => {
              phoneListRequested = true;
              navigate("/");
            }}
          >
            {t("landing.openList", undefined, "Folders and sessions")}
          </button>
        )}
        <button type="button" className={BTN} data-testid="setup-skip-all" onClick={onSkip}>
          {t("landing.skipSetup", undefined, "Skip setup")}
        </button>
      </div>
      <div className="text-center">
        <div className="mb-2 text-6xl text-[var(--accent-primary)] opacity-50" aria-hidden="true">π</div>
        <div className="text-lg font-semibold text-[var(--text-primary)]">{t("landing.welcome", undefined, "Welcome to pi-dashboard")}</div>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">{t("landing.stepsHint", undefined, "A few quick steps to get your first session running.")}</p>
      </div>
      <Suspense fallback={null}>
        <SetupFlow state={state} initialStep={parseSetupStep(search.get("setup"))} navigate={navigate} />
      </Suspense>
    </div>
  );
}

/**
 * The start page. While setup is unfinished (and not skipped on this device) it shows the greeting and the
 * setup steps; `/setup` always does. Whether to show is decided once, when the live state first loads,
 * so finishing a step never pulls the flow away before Ready.
 * See change: redesign-settings-ux-and-onboarding (tasks 17.1, 17.3).
 */
export function LandingPage({ navigate, frozen }: LandingPageProps = {}) {
  const { t } = useI18n();
  const [onSetupRoute] = useRoute("/setup");
  const [search] = useSearchParams();
  // A search link `/?setup=<step>` always opens that step, even when setup is finished.
  const deepLink = parseSetupStep(search.get("setup")) !== null;
  const [skipped, setSkipped] = useState(() => readSetupMemory().dismissed);
  const phone = useMobile();
  const probe = useSetupState();
  // Latched at first load: true = show the setup for the life of this page.
  const [show, setShow] = useState<boolean | null>(null);
  useEffect(() => {
    if (show === null && !probe.loading) setShow(onSetupRoute || deepLink || !isSetupFinished(probe.done));
  }, [show, probe.loading, probe.done, onSetupRoute, deepLink]);

  // Phone: `/` is the session list; while the setup shows, move to `/setup` so the setup is the visible
  // panel (the list sits behind the menu button). Skipping, or opening the list, leaves it at `/`.
  // A `/?setup=<step>` link keeps its step on the way.
  const toSetup = !!navigate && phone && show === true && !onSetupRoute && (deepLink || (!skipped && !phoneListRequested));
  const setupStep = search.get("setup");
  useEffect(() => {
    if (toSetup) navigate?.(deepLink && setupStep ? `/setup?setup=${encodeURIComponent(setupStep)}` : "/setup", { replace: true });
  }, [toSetup, navigate, deepLink, setupStep]);

  // No navigation context (stories, bare tests): the original minimal placeholder.
  if (!navigate) return <Placeholder text={t("landing.selectSession", undefined, "Select a session to get started")} />;
  if (!show || (skipped && !onSetupRoute && !deepLink)) {
    return <Placeholder text={show === null ? undefined : t("landing.selectSession", undefined, "Select a session to get started")} />;
  }
  return (
    <SetupStart
      state={probe}
      navigate={navigate}
      frozen={frozen}
      onSkip={() => {
        writeSetupMemory({ dismissed: true });
        setSkipped(true);
        if (onSetupRoute) navigate("/");
      }}
    />
  );
}
