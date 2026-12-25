// Tasks in the change's shape: parentId / depth on a worker task, or parentSessionId for a child of a host session.
export const REPO = "/Users/dev/Projects/pi-agent-dashboard";
export interface TaskRow { id: string; title: string; state: "Running" | "Idle" | "Finished" | "Worker offline"; worker: string; changes: string; stopsIn?: string; children?: TaskRow[] }
export interface Root { session?: string; task?: TaskRow; children?: TaskRow[] }

export const TREES: Root[] = [
  { task: { id: "t1", title: "Fix flaky bridge reconnect test", state: "Running", worker: "node-5", changes: "3 files, +42 −7", children: [
    { id: "t1a", title: "Write a reproduction for the lost socket", state: "Running", worker: "node-5", changes: "1 file, +88 −0", children: [
      { id: "t1a1", title: "Check the same race on Podman", state: "Running", worker: "studio-mac", changes: "Nothing returned yet" },
    ] },
    { id: "t1b", title: "Update the reconnect docs", state: "Idle", worker: "studio-mac", changes: "2 files, +19 −4", stopsIn: "stops in 3 min" },
  ] } },
  { session: "Calm sidebar rows", children: [
    { id: "t2", title: "Measure row height on small screens", state: "Finished", worker: "node-5", changes: "4 files, +61 −12" },
  ] },
  { task: { id: "t3", title: "Port session export to streams", state: "Worker offline", worker: "home-imac", changes: "5 files, +120 −31" } },
];
export const descendants = (t: TaskRow): TaskRow[] => (t.children ?? []).flatMap((c) => [c, ...descendants(c)]);
export const live = (t: TaskRow) => t.state !== "Finished";
export const count = (n: number) => `${n} child ${n === 1 ? "task" : "tasks"}`;
