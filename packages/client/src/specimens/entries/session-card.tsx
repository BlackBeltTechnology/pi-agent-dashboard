/**
 * Specimen renderer: one sidebar `SessionCard`, at sidebar width. Callbacks are no-ops (illustrative card);
 * the folder-level data the real list passes (OpenSpec, processes) is left out. See change: add-welcome-tutorial (task 5.3).
 */
import { SessionCard } from "../../components/session/SessionCard.js";
import type { SessionCardFixture } from "../fixtures/sessions.js";

const noop = (): void => {};

export default function SessionCardSpecimen({ fixture }: { fixture: SessionCardFixture }) {
  return (
    <div className="w-[340px] max-w-full" data-testid="specimen-session-card">
      <SessionCard
        session={fixture.session}
        selectedId={undefined}
        onSelect={noop}
        now={fixture.now}
        showGitInfo
        isHidden={false}
        onArchive={noop}
        contextUsage={fixture.contextUsage}
      />
    </div>
  );
}
