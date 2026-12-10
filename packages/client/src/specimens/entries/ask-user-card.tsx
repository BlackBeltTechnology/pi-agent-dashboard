/**
 * Specimen renderer: the live `ask_user` question card (pending state) via the interactive-renderer registry.
 * Answering is a no-op (the tutorial card is illustrative). See change: add-welcome-tutorial (task 5.3).
 */
import { getInteractiveRenderer } from "../../components/interactive-renderers/registry.js";
import type { AskUserFixture } from "../fixtures/project-init.js";

const noop = (): void => {};

export default function AskUserCard({ fixture }: { fixture: AskUserFixture }) {
  const Renderer = getInteractiveRenderer(fixture.method);
  return <Renderer requestId={`specimen-${fixture.method}`} method={fixture.method} params={fixture.params} status="pending" onRespond={noop} onCancel={noop} />;
}
