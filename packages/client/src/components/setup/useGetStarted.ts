/**
 * "Get started k of 3" for the Settings rail and phone list: live count of the done counted steps, the
 * link into the start page at the next step, `null` when loading or finished. Pass the SAVED
 * `defaultModel` so a save on Default model & roles updates the pill without a reload.
 * See change: redesign-settings-ux-and-onboarding (task 19.15, spec "Get started in the Settings rail").
 */
import { isSetupFinished, nextSetupStep, SETUP_TOTAL, setupDoneCount } from "./setup-model.js";
import { type SharedCatalogue, useSetupState } from "./useSetupState.js";

export interface GetStarted {
  done: number;
  total: number;
  /** `/setup?setup=<next step>`. */
  path: string;
}

/** `catalogue`: the panel's own model catalogue, so the pill never issues a second `GET /api/models`. */
export function useGetStarted(savedDefaultModel?: string | null, catalogue?: SharedCatalogue): GetStarted | null {
  const { loading, done } = useSetupState({ savedDefaultModel, catalogue });
  if (loading || isSetupFinished(done)) return null;
  return { done: setupDoneCount(done), total: SETUP_TOTAL, path: `/setup?setup=${nextSetupStep(done)}` };
}
