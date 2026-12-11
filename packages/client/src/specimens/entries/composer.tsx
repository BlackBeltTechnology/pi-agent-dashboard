/**
 * Specimen renderer: the chat composer (`CommandInput`) with model + thinking pickers. The draft is local
 * state seeded from the fixture; sending is a no-op (illustrative). See change: add-welcome-tutorial (task 5.3).
 */
import { useState } from "react";
import { CommandInput } from "../../components/chat/CommandInput.js";
import type { ComposerFixture } from "../fixtures/composer.js";

const noop = (): void => {};

export default function ComposerSpecimen({ fixture }: { fixture: ComposerFixture }) {
  const [draft, setDraft] = useState(fixture.draft);
  const [model, setModel] = useState(fixture.model);
  const [thinking, setThinking] = useState(fixture.thinkingLevel);
  return (
    <div className="w-full max-w-[720px]" data-testid="specimen-composer">
      <CommandInput
        commands={[...fixture.commands]}
        onSend={noop}
        onAbort={noop}
        sessionStatus={fixture.sessionStatus}
        draft={draft}
        onDraftChange={setDraft}
        model={model}
        models={[...fixture.models]}
        thinkingLevel={thinking}
        onSelectModel={setModel}
        onSelectThinkingLevel={setThinking}
        contextUsage={fixture.contextUsage}
        commandsOrigin="live"
      />
    </div>
  );
}
