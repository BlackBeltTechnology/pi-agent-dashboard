import { t as i18nT } from "../../lib/i18n/i18n.js";
import { indicatorTitle, isStepDone, type SetupDone, type SetupStepId, STEP_LABEL } from "./setup-model.js";

/**
 * Progress bar + "Get started k of 3 · <step>" line. Segment: done green, current accent, later
 * neutral, skipped amber (also when current). Done is derived, never stored.
 * See change: redesign-settings-ux-and-onboarding (task 17.2).
 */
export function SetupIndicator({ plan, step, done, providerSkipped }: {
  plan: readonly SetupStepId[];
  step: SetupStepId;
  done: SetupDone;
  providerSkipped: boolean;
}) {
  const i = plan.indexOf(step);
  return (
    <div data-testid="setup-indicator" className="mb-6">
      <div className="flex gap-1.5" role="progressbar" aria-valuemin={1} aria-valuemax={plan.length} aria-valuenow={i + 1} aria-label={i18nT("setup.setupIndicator.setupProgress", undefined, "Setup progress")}>
        {plan.map((st, k) => {
          const skipped = providerSkipped && !done.provider && (st === "provider" || st === "model");
          const tone = skipped
            ? "bg-[var(--severity-warning-fg)]"
            : k === i
              ? "bg-[var(--accent-primary)]"
              : k < i || isStepDone(st, done)
                ? "bg-[var(--severity-success-fg)]"
                : "bg-[var(--bg-tertiary)]";
          return (
            <span
              key={st}
              title={skipped ? `${STEP_LABEL[st]}: skipped` : STEP_LABEL[st]}
              data-testid={skipped ? `setup-skipped-${st}` : undefined}
              className={`h-1.5 flex-1 rounded-full ${tone}`}
            />
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 text-[12px] text-[var(--text-secondary)]">
        <span className="font-semibold text-[var(--text-primary)]" data-testid="setup-indicator-title">{indicatorTitle(step)}</span>
        <span className="flex-1" />
        <span>{i18nT("setup.setupIndicator.savedYouCanCloseThis", undefined, "Saved. You can close this page and come back.")}</span>
      </div>
    </div>
  );
}
