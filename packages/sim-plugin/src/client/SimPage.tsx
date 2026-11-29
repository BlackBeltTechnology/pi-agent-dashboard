/** SIM folder page container: loads data, wires actions, renders SimPageView. */
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import type { OutcomeResult, SimScope } from "../shared/types.js";
import {
  dismissDraft,
  fetchProjectConfig,
  type LinkBody,
  linkDraft,
  postEvent,
  saveProjectGlobs,
  startObservation,
} from "./sim-api.js";
import { type SimTab, SimPageView } from "./SimPageView.js";
import { useSimDrafts, useSimProblem, useSimProblems } from "./useSimData.js";

export function SimPage({ cwd, onBack }: { cwd: string; onBack: () => void }): React.ReactElement {
  const [scope, setScope] = useState<SimScope>("project");
  const [tab, setTab] = useState<SimTab>("problems");
  const [selectedId, setSelectedId] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const problems = useSimProblems(scope, cwd);
  const problem = useSimProblem(scope, cwd, selectedId);
  const drafts = useSimDrafts(cwd);
  const [globs, setGlobs] = useState<{ custom: string[]; defaults: string[] }>();

  useEffect(() => {
    if (tab !== "settings") return;
    fetchProjectConfig(cwd).then(
      (c) => setGlobs({ custom: c.harnessGlobs, defaults: c.defaults }),
      (e: unknown) => setActionError(e instanceof Error ? e.message : String(e)),
    );
  }, [tab, cwd]);

  // Poll while the observer runs.
  const running = problems.data?.observer.running;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(problems.refetch, 2000);
    return () => clearInterval(id);
  }, [running, problems.refetch]);

  const refresh = useCallback(() => {
    problems.refetch();
    problem.refetch();
    drafts.refetch();
  }, [problems.refetch, problem.refetch, drafts.refetch]);

  const run = useCallback(
    (fn: () => Promise<unknown>) => {
      setActionError(undefined);
      fn().then(refresh, (e: unknown) => setActionError(e instanceof Error ? e.message : String(e)));
    },
    [refresh],
  );

  return (
    <SimPageView
      folderName={cwd.split(/[\\/]/).pop() || cwd}
      scope={scope}
      onScope={(s) => {
        setScope(s);
        setSelectedId(undefined);
        if (s === "global" && tab === "settings") setTab("problems");
      }}
      tab={tab}
      onTab={setTab}
      data={problems.data}
      error={actionError ?? problems.error}
      selected={selectedId ? problem.data : undefined}
      onSelect={setSelectedId}
      drafts={drafts.data ?? []}
      projectGlobs={globs}
      onSaveGlobs={(next) =>
        run(async () => {
          await saveProjectGlobs(cwd, next);
          setGlobs((g) => (g ? { ...g, custom: next } : g));
        })
      }
      onObserve={() => run(startObservation)}
      onBack={onBack}
      timeline={{
        mark: (attempt: string, prediction: number, result: OutcomeResult) =>
          run(() => postEvent(scope, cwd, { type: "manual-outcome", attempt, prediction, result })),
        revert: (attempt) => run(() => postEvent(scope, cwd, { type: "revert", attempt })),
        approve: (attempt) => run(() => postEvent(scope, cwd, { type: "review", attempt, decision: "approve" })),
        merge: (from, into) =>
          run(async () => {
            await postEvent(scope, cwd, { type: "merge", from, into });
            setSelectedId(into);
          }),
      }}
      review={{
        link: async (draft: string, body: LinkBody) => {
          await linkDraft(cwd, draft, body);
          refresh();
        },
        dismiss: (draft) => run(() => dismissDraft(cwd, draft)),
        approve: (attempt) => run(() => postEvent(scope, cwd, { type: "review", attempt, decision: "approve" })),
        open: (id) => {
          setSelectedId(id);
          setTab("problems");
        },
      }}
    />
  );
}
