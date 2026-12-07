import { mdiCheckCircle } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { BTN, Row } from "../settings/kit/index.js";
import { ModelSelector } from "../settings/ModelSelector.js";
import { SETUP_PROVIDERS } from "./setup-providers.js";
import { CARD, H2, LEAD, OK_TEXT } from "./setup-ui.js";
import type { SetupState } from "./useSetupState.js";

/** The recommended `provider/id` for the connected providers' models, else their first model. */
function recommendedModel(state: Pick<SetupState, "connected" | "models">): string | undefined {
  const ids = new Set(state.connected.map((c) => c.id));
  const own = state.models.filter((m) => ids.has(m.provider));
  for (const p of SETUP_PROVIDERS) {
    const hit = p.recommended && own.find((m) => m.provider === p.catalogueId && m.id === p.recommended);
    if (hit) return `${hit.provider}/${hit.id}`;
  }
  return own[0] ? `${own[0].provider}/${own[0].id}` : undefined;
}

/**
 * Default model: the models of the tested provider in the picker plus "Use <recommended>". The choice
 * is config `defaultModel`, the same key Settings › Models › Default model & roles reads and writes.
 * See change: redesign-settings-ux-and-onboarding (task 17.2).
 */
export function ModelStep({ state }: { state: SetupState }) {
  const [error, setError] = useState(false);
  const own = state.models.filter((m) => state.connected.some((c) => c.id === m.provider));
  const rec = recommendedModel(state);
  const recLabel = rec?.split("/").slice(1).join("/");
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
          help={`${recLabel ?? "A balanced model"} is a good balance of speed and quality to start with. You can change it any time; roles and per-session changes come later.`}
        />
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <ModelSelector current={current} models={own} placeholder={i18nT("setup.modelStep.chooseAModel", undefined, "Choose a model")} onSelect={(m) => void choose(m)} />
          </div>
          {rec && current !== rec && (
            <button type="button" className={BTN} data-testid="setup-use-recommended" onClick={() => void choose(rec)}>Use {recLabel}</button>
          )}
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
