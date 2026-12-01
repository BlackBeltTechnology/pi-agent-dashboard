/**
 * Bounded re-ask for a run whose start the client never saw (an orphan: an
 * event with no state, no `flow_complete`, not closed — its records fell into
 * the replay gap). While orphans exist it sends `plugin_action
 * flow.request-catalog`: the plugin server relays `dashboard-flows:report-files`
 * to the bridge, which answers with the active run's `flow_run_snapshot`.
 * First ask after one re-ask interval, then every interval, up to the catalog
 * attempts per mount; a new orphan runId restarts the budget. Timings are the
 * catalog timings. Called by ONE host per viewed session (`FlowsContextGroup`);
 * server rate limiting collapses any extra asks.
 *
 * See change: fix-flow-reattach-per-run-state (D5).
 */
import { usePluginConfigOf, usePluginSend } from "@blackbelt-technology/dashboard-plugin-runtime";
import { useEffect, useMemo, useRef } from "react";
import { readCatalogTimings } from "../catalog-timings.js";
import { FLOW_REQUEST_CATALOG_ACTION } from "../flow-catalog-contract.js";
import { useFlowsSessionState } from "./FlowsSessionStateContext.js";
import { makeSafeSend } from "./send-safe.js";

export function useRunReattach(sessionId: string): void {
  const { orphanRunIds } = useFlowsSessionState(sessionId);
  const send = usePluginSend();
  const dispatch = useMemo(() => makeSafeSend(send), [send]);
  const config = usePluginConfigOf<Record<string, unknown>>("flows");
  const { reaskIntervalMs, reaskAttempts } = readCatalogTimings(config);
  const orphanKey = orphanRunIds?.join("\n") ?? "";
  const attempts = useRef(0);
  const budgeted = useRef(new Set<string>());

  useEffect(() => {
    if (!orphanKey) return;
    const ids = orphanKey.split("\n");
    if (ids.some((id) => !budgeted.current.has(id))) {
      attempts.current = 0;
      for (const id of ids) budgeted.current.add(id);
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      timer = undefined;
      attempts.current++;
      dispatch({ type: "plugin_action", pluginId: "flows", sessionId, action: FLOW_REQUEST_CATALOG_ACTION, payload: {} });
      if (attempts.current < reaskAttempts) timer = setTimeout(tick, reaskIntervalMs);
    };
    if (attempts.current < reaskAttempts) timer = setTimeout(tick, reaskIntervalMs);
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [orphanKey, dispatch, sessionId, reaskAttempts, reaskIntervalMs]);
}
