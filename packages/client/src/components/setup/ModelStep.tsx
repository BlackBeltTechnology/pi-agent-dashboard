import { mdiCheckCircle } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { Row } from "../settings/kit/index.js";
import { ModelSelector } from "../settings/ModelSelector.js";
import { CARD, H2, LEAD, OK_TEXT } from "./setup-ui.js";
import type { SetupState } from "./useSetupState.js";

/**
 * Default model: the models of the connected providers in the picker; the user picks (no recommended model). The choice
 * is config `defaultModel`, the same key Settings › Models › Default model & roles reads and writes.
 * See change: redesign-settings-ux-and-onboarding (task 17.2).
 */
export function ModelStep({ state }: { state: SetupState }) {
  const [error, setError] = useState(false);
  const own = state.models.filter((m) => state.connected.some((c) => c.id === m.provider));
  const current = state.done.model ? state.defaultModel : undefined;
  const choose = async (model: string) => setError(!(await state.saveConfig({ defaultModel: model })));
  const chosenLabel = current?.split("/").slice(1).join("/") || current;
  return (
    <div data-testid="setup-model">
      <h1 className={H2}>{i18nT("setup.modelStep.pickYourDefaultModel", undefined, "Pick your default model")}</h1>
      <p className={LEAD}>{i18nT("setup.modelStep.newSessionsStartWithThis", undefined, "New sessions start with this model.")}</p>
      <div className={`${CARD} mt-4`}>
        <Row
          label="Default model"
          help="Pick any model from your connected providers. You can change it any time; roles and per-session changes come later."
        />
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <ModelSelector current={current} models={own} placeholder={i18nT("setup.modelStep.chooseAModel", undefined, "Choose a model")} onSelect={(m) => void choose(m)} />
          </div>
        </div>
        {current && (
          <p data-testid="setup-model-picked" className={`mt-2 ${OK_TEXT}`}>
            <Icon path={mdiCheckCircle} size={0.7} aria-hidden />{chosenLabel} will be used for new sessions.
          </p>
        )}
        {error && <p role="alert" className="mt-2 text-[13px] text-[var(--severity-error-fg)]">{i18nT("setup.modelStep.couldnTSaveTheDefault", undefined, "Couldn't save the default model. Try again.")}</p>}
      </div>
    </div>
  );
}
