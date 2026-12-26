/** Settings of the SIM page: read later sessions (both scopes) and the project's extra harness paths. */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import type { SimObserverStatus, SimScope } from "../shared/types.js";
import { GlobsEditor } from "./GlobsEditor.js";
import { BUTTON, HEADING } from "./ui.js";

export interface SimSettingsProps {
  scope: SimScope;
  observer?: SimObserverStatus;
  onObserve: () => void;
  projectGlobs?: { custom: string[]; defaults: string[] };
  onSaveGlobs: (globs: string[]) => void;
}

const SOFT = "text-[13px] leading-relaxed text-[var(--text-secondary)]";

function LastRun({ run }: { run: NonNullable<SimObserverStatus["lastRun"]> }): React.ReactElement {
  const t = useT();
  const at = new Date(run.at).toLocaleString();
  return (
    <p className="text-[12px] text-[var(--text-secondary)]" data-testid="sim-observer-last">
      {run.error
        ? t("lastReadFailed", { error: run.error }, `The last run failed: ${run.error}`)
        : t("lastRead", { at, s: run.sessions, n: run.changed }, `Last run ${at}: ${run.sessions} sessions, ${run.changed} new results.`)}
    </p>
  );
}

export function SimSettings({ scope, observer, onObserve, projectGlobs, onSaveGlobs }: SimSettingsProps): React.ReactElement {
  const t = useT();
  const { done = 0, total = 0 } = observer?.progress ?? {};
  return (
    <div className="grid max-w-2xl grid-cols-[minmax(0,1fr)] gap-6 p-4 md:p-6" data-testid="sim-settings">
      <section className="grid gap-2">
        <h2 className={HEADING}>{t("readTitle", undefined, "Results from later sessions")}</h2>
        <p className={SOFT}>
          {t("readHelp", undefined, "Looks through the sessions that ran after a fix for the same command or the same error. It doesn't run any checks itself.")}
        </p>
        <div>
          <button type="button" className={BUTTON} onClick={onObserve} disabled={observer?.running} data-testid="sim-observe">
            {observer?.running ? t("reading", { done, total }, `Reading… ${done}/${total}`) : t("readNow", undefined, "Read later sessions now")}
          </button>
        </div>
        {observer?.lastRun && <LastRun run={observer.lastRun} />}
      </section>
      {scope === "project" && (
        <section className="grid gap-2" data-testid="sim-project-paths">
          <h2 className={HEADING}>{t("pathsTitle", undefined, "Extra files that count as agent instructions")}</h2>
          <p className={SOFT}>
            {t("pathsHelp", undefined, "A change to one of these files gets a note too. A pattern needs a .pi/ folder in it, or it names one file in the project's root. Saved in .pi/sim/config.json and shared with the team.")}
          </p>
          <GlobsEditor globs={projectGlobs?.custom ?? []} onChange={onSaveGlobs} testId="sim-project-globs" />
          <h3 className="mt-2 text-[12px] font-semibold text-[var(--text-secondary)]">{t("pathsDefault", undefined, "Always included")}</h3>
          <ul className="m-0 grid list-none gap-0.5 p-0">
            {(projectGlobs?.defaults ?? []).map((g) => (
              <li key={g}>
                <code className="text-[12px] text-[var(--text-secondary)]">{g}</code>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
