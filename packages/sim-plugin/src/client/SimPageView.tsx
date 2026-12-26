/**
 * SIM page (presentational): one list of fixes grouped by what the user does next, and one item. All data and
 * actions come in through props. See change: redesign-sim-page-and-agent-checks.
 */
import { SelectField } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiArrowLeft, mdiChevronRight, mdiCogOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import type { ProblemGroup, SimDraft, SimProblemDetail, SimProblemSummary, SimProblemsResponse, SimScope } from "../shared/types.js";
import { type FixActions, FixDetail } from "./FixDetail.js";
import { day, problemTitle, StatusPill } from "./labels.js";
import { useSimT } from "./page-i18n.js";
import { SimSettings, type SimSettingsProps } from "./SimSettings.js";
import { type EditActions, UnlinkedEdits } from "./UnlinkedEdits.js";
import { BUTTON, ICON_BUTTON } from "./ui.js";

/** The list entry of the edits without a note. */
export const EDITS = "edits";

const GROUPS: readonly ProblemGroup[] = ["needs", "waiting", "finished"];
const inGroup = (problems: readonly SimProblemSummary[], g: ProblemGroup) => problems.filter((p) => p.group === g);

/** What a wide screen shows before the user picks something: the first item in list order. */
export function firstItem(problems: readonly SimProblemSummary[], edits: number): string | undefined {
  return inGroup(problems, "needs")[0]?.id ?? (edits ? EDITS : (inGroup(problems, "waiting")[0] ?? inGroup(problems, "finished")[0])?.id);
}

export interface SimPageViewProps {
  folderName: string;
  scope: SimScope;
  onScope: (s: SimScope) => void;
  data?: SimProblemsResponse;
  error?: string;
  /** Problem id or `EDITS` shown next to the list. */
  shown?: string;
  /** The user chose it: a narrow screen then shows the item instead of the list. */
  picked: boolean;
  onPick: (id: string | undefined) => void;
  /** Details of `shown`, once loaded. */
  selected?: SimProblemDetail;
  /** Edits without a note, of both scopes. */
  drafts: SimDraft[];
  settingsOpen: boolean;
  onSettings: (open: boolean) => void;
  settings: Pick<SimSettingsProps, "onObserve" | "projectGlobs" | "onSaveGlobs">;
  onBack: () => void;
  actions: FixActions;
  edits: EditActions;
}

const ROW = "focus-ring flex w-full items-start gap-2 rounded-md px-2.5 py-2 text-left hover:bg-[var(--bg-hover)]";

function FixRow({ p, selected, onPick }: { p: SimProblemSummary; selected: boolean; onPick: () => void }): React.ReactElement {
  const t = useSimT();
  return (
    <li>
      <button
        type="button"
        data-testid="sim-problem-row"
        data-problem-id={p.id}
        data-state={p.state}
        aria-current={selected ? "true" : undefined}
        onClick={onPick}
        className={`${ROW} ${selected ? "md:bg-[var(--accent-soft)]" : ""}`}
      >
        <span className="min-w-0 flex-1">
          <span className={`block text-[13px] text-[var(--text-primary)] [overflow-wrap:anywhere] ${selected ? "font-semibold" : ""}`}>{problemTitle(t, p)}</span>
          {p.hiddenReason && <span className="block text-[12px] text-[var(--text-secondary)] [overflow-wrap:anywhere]">{p.hiddenReason}</span>}
          <span className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-secondary)]">
            <StatusPill t={t} s={p} />
            <time dateTime={p.latestAt}>{day(p.latestAt)}</time>
            {p.attempts > 1 && <span data-testid="sim-problem-attempts">{t("tries", { n: p.attempts }, `${p.attempts} tries`)}</span>}
          </span>
        </span>
      </button>
    </li>
  );
}

function FixList({ data, edits, shown, onPick }: { data: SimProblemsResponse; edits: number; shown?: string; onPick: (id: string) => void }): React.ReactElement {
  const t = useSimT();
  const titles: Record<ProblemGroup, string> = {
    needs: t("groupNeeds", undefined, "Needs you"),
    waiting: t("groupWaiting", undefined, "Did these work?"),
    finished: t("groupFinished", undefined, "Finished"),
  };
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 py-1">
      {GROUPS.map((g) => {
        const problems = inGroup(data.problems, g);
        const own = g === "needs" ? edits : 0;
        if (problems.length + own === 0) return null;
        return (
          <section key={g} data-testid={`sim-group-${g}`} aria-labelledby={`sim-group-${g}`}>
            <h2 id={`sim-group-${g}`} className="px-2.5 text-[12px] font-semibold text-[var(--text-secondary)]">
              {titles[g]} ({problems.length + own})
            </h2>
            <ul className="m-0 mt-1 grid list-none grid-cols-[minmax(0,1fr)] gap-0.5 p-0">
              {problems.map((p) => (
                <FixRow key={p.id} p={p} selected={shown === p.id} onPick={() => onPick(p.id)} />
              ))}
              {own > 0 && (
                <li>
                  <button
                    type="button"
                    data-testid="sim-edits-row"
                    aria-current={shown === EDITS ? "true" : undefined}
                    onClick={() => onPick(EDITS)}
                    className={`${ROW} items-center ${shown === EDITS ? "font-semibold md:bg-[var(--accent-soft)]" : ""}`}
                  >
                    <span className="min-w-0 flex-1 text-[13px] text-[var(--text-primary)]">{t("editsRow", { n: own }, `Changes without a note: ${own}`)}</span>
                    <Icon path={mdiChevronRight} size={0.65} className="shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                  </button>
                </li>
              )}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function Header(p: Pick<SimPageViewProps, "folderName" | "scope" | "onScope" | "settingsOpen" | "onSettings" | "onBack">): React.ReactElement {
  const t = useSimT();
  const settings = t("settings", undefined, "Settings");
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--border-primary)] px-4 py-3">
      <button type="button" onClick={p.onBack} aria-label={t("back", undefined, "Back")} className={ICON_BUTTON} data-testid="sim-back">
        <Icon path={mdiArrowLeft} size={0.75} aria-hidden="true" />
      </button>
      <div className="min-w-0 flex-1 basis-72">
        <h1 className="text-lg font-semibold leading-tight text-[var(--text-primary)]">{t("title", undefined, "Agent fixes")}</h1>
        <p className="text-[13px] text-[var(--text-secondary)]">
          {t("intro", undefined, "When an agent changes its own instructions or skills, it leaves a note here. Later agents read the notes.")}
        </p>
      </div>
      <SelectField
        label={t("showFor", undefined, "Show fixes for")}
        hint={null}
        value={p.scope}
        options={[
          { value: "project", label: p.folderName },
          { value: "global", label: t("allProjects", undefined, "All projects") },
        ]}
        onChange={(v) => p.onScope(v === "global" ? "global" : "project")}
        testIds={{ control: "sim-scope" }}
      />
      {p.settingsOpen ? (
        <button type="button" className={BUTTON} data-testid="sim-settings-close" onClick={() => p.onSettings(false)}>
          {t("closeSettings", undefined, "Back to the fixes")}
        </button>
      ) : (
        <button type="button" aria-label={settings} title={settings} className={ICON_BUTTON} data-testid="sim-settings-open" onClick={() => p.onSettings(true)}>
          <Icon path={mdiCogOutline} size={0.75} aria-hidden="true" />
        </button>
      )}
    </header>
  );
}

export function SimPageView(p: SimPageViewProps): React.ReactElement {
  const t = useSimT();
  const { data } = p;
  const drafts = p.drafts.filter((d) => d.scope === p.scope);
  const empty = data && data.problems.length === 0 && drafts.length === 0;
  let body: React.ReactNode = null;
  if (p.settingsOpen) body = <div className="min-h-0 flex-1 overflow-y-auto"><SimSettings scope={p.scope} observer={data?.observer} {...p.settings} /></div>;
  else if (!data) body = !p.error && <p className="p-6 text-[13px] text-[var(--text-secondary)]">{t("loading", undefined, "Loading…")}</p>;
  else if (empty)
    body = (
      <div className="grid max-w-xl gap-2 p-6" data-testid="sim-empty">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">{t("emptyTitle", undefined, "No fixes yet")}</h2>
        <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
          {t("emptyText", undefined, "The first note appears after an agent edits AGENTS.md, a skill or a prompt. You don't need to set anything up.")}
        </p>
      </div>
    );
  else
    body = (
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        <nav aria-label={t("title", undefined, "Agent fixes")} data-testid="sim-list" className={`${p.picked ? "hidden md:block" : ""} min-w-0 overflow-y-auto border-[var(--border-secondary)] p-2 md:border-r`}>
          <FixList data={data} edits={drafts.length} shown={p.shown} onPick={p.onPick} />
        </nav>
        <div data-testid="sim-item" className={`${p.picked ? "" : "hidden md:block"} min-w-0 overflow-y-auto p-4 md:p-6`}>
          {p.shown === EDITS && <UnlinkedEdits drafts={drafts} problems={data.problems} actions={p.edits} onBack={() => p.onPick(undefined)} />}
          {p.selected && p.selected.id === p.shown && (
            <FixDetail key={p.selected.id} problem={p.selected} others={data.problems} project={p.scope === "project"} actions={p.actions} onBack={() => p.onPick(undefined)} />
          )}
        </div>
      </div>
    );
  return (
    <div className="flex h-full flex-col bg-[var(--bg-primary)]" data-testid="sim-page" data-scope={p.scope}>
      <Header {...p} />
      {!!data?.unreadable && (
        <p className="border-b border-[var(--border-secondary)] px-4 py-2 text-[12px] text-[var(--severity-warning-fg)]" data-testid="sim-unreadable">
          {t("unreadableFiles", { n: data.unreadable }, `Notes or decisions that could not be read and are skipped: ${data.unreadable}`)}
        </p>
      )}
      {p.error && (
        <p role="alert" className="px-4 py-2 text-[13px] text-[var(--severity-error-fg)]" data-testid="sim-error">
          {p.error}
        </p>
      )}
      {body}
    </div>
  );
}
