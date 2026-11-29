/** Data hooks for the SIM page and sidebar row. */
import { useCallback, useEffect, useState } from "react";
import type { SimDraft, SimProblemDetail, SimProblemsResponse, SimScope } from "../shared/types.js";
import { fetchDrafts, fetchProblem, fetchProblems } from "./sim-api.js";

interface Loadable<T> {
  data: T | undefined;
  error: string | undefined;
  loading: boolean;
  refetch: () => void;
}

function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, deps: unknown[], enabled = true): Loadable<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(enabled);
  const [tick, setTick] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: deps are the caller's inputs.
  useEffect(() => {
    if (!enabled) return;
    const ac = new AbortController();
    setLoading(true);
    load(ac.signal).then(
      (d) => {
        if (ac.signal.aborted) return;
        setData(d);
        setError(undefined);
        setLoading(false);
      },
      (e: unknown) => {
        if (ac.signal.aborted) return;
        setError(e instanceof Error ? e.message : String(e));
        setLoading(false);
      },
    );
    return () => ac.abort();
  }, [...deps, tick, enabled]);
  const refetch = useCallback(() => setTick((n) => n + 1), []);
  return { data, error, loading, refetch };
}

export const useSimProblems = (scope: SimScope, cwd: string): Loadable<SimProblemsResponse> =>
  useLoad((s) => fetchProblems(scope, cwd, s), [scope, cwd], !!cwd);

export const useSimProblem = (scope: SimScope, cwd: string, id: string | undefined): Loadable<SimProblemDetail> =>
  useLoad((s) => fetchProblem(scope, cwd, id as string, s), [scope, cwd, id], !!cwd && !!id);

export const useSimDrafts = (cwd: string): Loadable<SimDraft[]> => useLoad((s) => fetchDrafts(cwd, s), [cwd], !!cwd);
