/** SIM folder page container: loads data, wires actions, renders SimPageView. */
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import type { SimScope } from "../shared/types.js";
import { EDITS, firstItem, SimPageView } from "./SimPageView.js";
import { dismissDraft, type EventInput, fetchProjectConfig, ignoreAgent, linkDraft, postEvent, saveProjectGlobs, startAgent, startObservation } from "./sim-api.js";
import { useSimDrafts, useSimProblem, useSimProblems } from "./useSimData.js";

const POLL_MS = 2000;

export function SimPage({ cwd, onBack }: { cwd: string; onBack: () => void }): React.ReactElement {
  const [scope, setScope] = useState<SimScope>("project");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pick, setPick] = useState<string>();
  const [pageError, setPageError] = useState<string>();
  const problems = useSimProblems(scope, cwd);
  const drafts = useSimDrafts(cwd);
  const list = problems.data?.scope === scope ? problems.data : undefined;
  const edits = (drafts.data ?? []).filter((d) => d.scope === scope).length;
  // A picked problem can disappear (merged elsewhere, records changed): fall back to the first item.
  const known = pick === EDITS || list?.problems.some((p) => p.id === pick);
  const shown = known ? pick : list && firstItem(list.problems, edits);
  const problem = useSimProblem(scope, cwd, shown === EDITS ? undefined : shown);
  const [globs, setGlobs] = useState<{ custom: string[]; defaults: string[] }>();
  const fail = (e: unknown) => setPageError(e instanceof Error ? e.message : String(e));

  useEffect(() => {
    if (!settingsOpen || scope !== "project") return;
    fetchProjectConfig(cwd).then(
      (c) => setGlobs({ custom: c.harnessGlobs, defaults: c.defaults }),
      (e: unknown) => setPageError(e instanceof Error ? e.message : String(e)),
    );
  }, [settingsOpen, scope, cwd]);

  const refresh = useCallback(() => {
    problems.refetch();
    problem.refetch();
    drafts.refetch();
  }, [problems.refetch, problem.refetch, drafts.refetch]);

  // Poll while the observer reads sessions or an agent works on the shown problem.
  const agentRunning = problem.data?.timeline.some((a) => a.predictions.some((p) => p.agent?.phase === "running"));
  const poll = list?.observer.running || agentRunning;
  useEffect(() => {
    if (!poll) return;
    const id = setInterval(refresh, POLL_MS);
    return () => clearInterval(id);
  }, [poll, refresh]);

  /** Do something about the shown item, keep showing it, and reload. The control that asked shows a refusal. */
  const act = async (fn: () => Promise<unknown>): Promise<void> => {
    setPageError(undefined);
    setPick(shown);
    await fn();
    refresh();
  };
  const event = (e: EventInput) => act(() => postEvent(scope, cwd, e));

  return (
    <SimPageView
      folderName={cwd.split(/[\\/]/).pop() || cwd}
      scope={scope}
      onScope={(s) => {
        setScope(s);
        setPick(undefined);
      }}
      data={list}
      error={pageError ?? problems.error ?? problem.error}
      shown={shown}
      picked={!!known}
      onPick={setPick}
      selected={problem.data}
      drafts={drafts.data ?? []}
      settingsOpen={settingsOpen}
      onSettings={setSettingsOpen}
      settings={{
        projectGlobs: globs,
        onSaveGlobs: (next) => {
          setPageError(undefined);
          saveProjectGlobs(cwd, next).then(() => setGlobs((g) => g && { ...g, custom: next }), fail);
        },
        onObserve: () => {
          setPageError(undefined);
          startObservation().then(refresh, fail);
        },
      }}
      onBack={onBack}
      actions={{
        mark: (attempt, prediction, result) => event({ type: "manual-outcome", attempt, prediction, result }),
        revert: (attempt) => event({ type: "revert", attempt }),
        review: (attempt, decision) => event({ type: "review", attempt, decision }),
        merge: async (from, into) => {
          await event({ type: "merge", from, into });
          setPick(into);
        },
        startAgent: async (kind, attempt, prediction, confirm) => {
          const r = await startAgent(cwd, { kind, attempt, prediction, ...(confirm ? { confirm } : {}) });
          setPick(shown);
          refresh();
          return r;
        },
        ignoreAgent: (job) => act(() => ignoreAgent(cwd, job)),
      }}
      edits={{
        link: (draft, body) => act(() => linkDraft(cwd, draft, body)),
        dismiss: (draft) => act(() => dismissDraft(cwd, draft)),
      }}
    />
  );
}
