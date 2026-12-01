/**
 * REAL3 fixture (test-plan key): the seq layout of session `01a2135b…`.
 * pi-flows restarts `seq` at 0 in every pi process, so three runs persisted in
 * one session interleave once core replay stable-sorts them by `seq` alone:
 *
 *   - `f8662098` started 11-26, seq 0..834, success
 *   - `9eb020f0` started 11-30, seq 1312..1517, aborted
 *   - `d585f5b9` started 12-01, seq 0..821, no `flow_complete` (live)
 *
 * Every record carries `data.runId` and its entry timestamp.
 * See change: fix-flow-reattach-per-run-state (test-plan REAL3).
 */
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";

export interface FlowRecord {
  seq: number;
  eventType: string;
  data: Record<string, unknown>;
  /** Entry timestamp (epoch ms). */
  ts: number;
}

export interface RunSpec {
  runId: string;
  flowName: string;
  steps: string[];
  startTs: number;
  seqFrom: number;
  seqTo: number;
  /** Terminal status; absent = still running (last step left running). */
  end?: "success" | "aborted";
  /** Size of each `flow_tool_result` output string. */
  outputBytes?: number;
}

/** One run's records, one per seq in `[seqFrom, seqTo]`, in append order. */
export function runRecords(spec: RunSpec): FlowRecord[] {
  const { runId, flowName, steps, startTs, seqFrom, seqTo, end, outputBytes = 16 } = spec;
  const recs: FlowRecord[] = [];
  const push = (seq: number, eventType: string, data: Record<string, unknown>) =>
    recs.push({ seq, eventType, data: { runId, ...data }, ts: startTs + (seq - seqFrom) * 1000 });
  push(seqFrom, "flow_started", {
    flowName,
    task: "",
    steps: steps.map((id) => ({ id, stepType: "agent", agent: id, blockedBy: [] })),
  });
  const bodyFrom = seqFrom + 1;
  const bodyTo = end ? seqTo - 1 : seqTo;
  const count = bodyTo - bodyFrom + 1;
  const chunkOf = (seq: number) => Math.floor(((seq - bodyFrom) * steps.length) / count);
  for (let seq = bodyFrom; seq <= bodyTo; seq++) {
    const k = chunkOf(seq);
    const id = steps[k];
    const first = seq === bodyFrom || chunkOf(seq - 1) !== k;
    const last = seq === bodyTo || chunkOf(seq + 1) !== k;
    const open = !end && k === steps.length - 1;
    if (first) push(seq, "flow_agent_started", { agentName: id, stepId: id });
    else if (last && !open) push(seq, "flow_agent_complete", { agentName: id, stepId: id, result: { success: true } });
    else if ((seq - bodyFrom) % 2 === 0) push(seq, "flow_tool_call", { agentName: id, stepId: id, toolName: "read", input: { path: `f${seq}` } });
    else push(seq, "flow_tool_result", { agentName: id, stepId: id, output: "o".repeat(outputBytes), isError: false });
  }
  if (end) push(seqTo, "flow_complete", { flowName, status: end });
  return recs;
}

export const T_F866 = Date.parse("2026-11-26T10:00:00Z");
export const T_9EB0 = Date.parse("2026-11-30T10:00:00Z");
export const T_D585 = Date.parse("2026-12-01T10:00:00Z");

export const REAL3_RUNS: RunSpec[] = [
  { runId: "f8662098", flowName: "batch:apply", steps: ["plan", "build", "verify"], startTs: T_F866, seqFrom: 0, seqTo: 834, end: "success" },
  { runId: "9eb020f0", flowName: "batch:apply", steps: ["review", "fix"], startTs: T_9EB0, seqFrom: 1312, seqTo: 1517, end: "aborted" },
  { runId: "d585f5b9", flowName: "batch:apply", steps: ["scan", "apply", "ship"], startTs: T_D585, seqFrom: 0, seqTo: 821 },
];

/** Records in file (append) order: run after run. */
export function real3Records(runs: RunSpec[] = REAL3_RUNS): FlowRecord[] {
  return runs.flatMap(runRecords);
}

/** Core replay order: stable sort by `seq` alone. */
export function replayEvents(records: FlowRecord[]): DashboardEvent[] {
  return [...records]
    .sort((a, b) => a.seq - b.seq)
    .map((r) => ({ seq: r.seq, timestamp: r.ts, eventType: r.eventType, data: r.data }) as unknown as DashboardEvent);
}

/** pi session entries (`flow-event` custom entries) for the bridge. */
export function sessionEntries(records: FlowRecord[]): Array<Record<string, unknown>> {
  return records.map((r, i) => ({
    type: "custom",
    id: `e${i}`,
    customType: "flow-event",
    data: { seq: r.seq, eventType: r.eventType, data: r.data },
    timestamp: new Date(r.ts).toISOString(),
  }));
}
