// Child tasks on workers: the task tree in Settings > Workers, the stop dialog, parent and child links on session cards,
// and the one-time approval. See change: add-nested-worker-delegation.
import { DashboardPage, locateSession, sessionTarget } from "@locate/dashboard-page.tsx";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import har from "@locate/settings.har.json";
import { Fix, type Fixtures, type Mock } from "mock-site/kit";
import type { ReactNode } from "react";
import { REPO, TREES } from "./data.ts";
import { SettingsWithWorkers } from "./inject.tsx";
import { Approval, CardLink, StopDialog, TasksPage } from "./parts.tsx";

const ok = (data: unknown) => ({ success: true, data });
const http = (): NonNullable<Fixtures["http"]> => ({
  "GET /api/git/head": () => ok({ branch: "develop", detached: false, hasSubmodules: false }),
  "GET /api/git/worktrees": () => ok({ worktrees: [] }),
  "GET /api/git/branches": () => ok({ current: "develop", detached: false, branches: [{ name: "develop", isRemote: false, isCurrent: true }] }),
  "GET /api/git/worktree/init-status": () => ok({ hasHook: false }),
  "GET /api/models": () => ok([]),
  "GET /api/roles": () => ok({}),
});
const fixtures = (): Fixtures => ({ http: http() });
const settings = (): Fixtures => ({ http: http(), har });
const Stage = ({ h, children }: { h: number; children: ReactNode }) => <div style={{ height: h }} className="bg-[var(--bg-primary)] text-[var(--text-primary)]">{children}</div>;
const Card = ({ children }: { children: ReactNode }) => <div className="bg-[var(--bg-secondary)] p-4">{children}</div>;

const parent = locateSession("s-parent", "Fix flaky bridge reconnect test", REPO, { status: "streaming" });
const child = locateSession("s-child", "Write a reproduction for the lost socket", REPO, { status: "streaming" });
const host = locateSession("s-host", "Calm sidebar rows", REPO);
const Cards = ({ phone, rings }: { phone?: boolean; rings?: boolean }) => (
  <>
    <DashboardPage phone={phone} sessions={[parent, child, host]} part={<div className="p-4"><Approval /></div>} />
    <CardLink session="s-parent" children={3} n={rings ? "4a" : undefined} />
    <CardLink session="s-child" parent="Fix flaky bridge reconnect test" n={rings ? "4b" : undefined} />
  </>
);
const root = TREES[0].task;
if (!root) throw new Error("fixture: first tree needs a task");
const walk = [
  { say: "Open a session that wants to delegate", target: sessionTarget("s-host"), act: "click" as const, expect: "locate-session-view" },
  { say: "asks once before it sends the repository", target: "locate-session-view", act: "spot" as const },
];

const mock: Mock = {
  title: "Child tasks on workers - tree, stop, cards, approval",
  category: "Sessions",
  change: "add-nested-worker-delegation",
  locate: { page: <Cards />, height: 640, fixtures, script: walk, phone: { page: <Cards phone />, fixtures, script: walk } },
  frames: [
    { title: "Tree A - always open", width: 1100, fixtures: settings, why: "Option A: every child is visible under its parent. A long list gets tall.",
      proposed: <Stage h={760}><SettingsWithWorkers start><TasksPage layout="open" rings="1" /></SettingsWithWorkers></Stage> },
    { title: "Tree B - folded", width: 1100, fixtures: settings, why: "Option B: one row per parent with a count. Click to see the children.",
      proposed: <Stage h={760}><SettingsWithWorkers start><TasksPage layout="folded" rings="2" /></SettingsWithWorkers></Stage>,
      script: [
        { say: "Open the children", target: "fold-t1", act: "click", expect: "task-t1a" },
        { say: "one level deeper", target: "fold-t1a", act: "click", expect: "task-t1a1" },
      ] },
    { title: "Stop a parent", width: 640, fixtures, why: "Says how many tasks stop, that commits come back first, and how to keep one.",
      proposed: <Stage h={320}><StopDialog t={root} onClose={() => {}} /></Stage> },
    { title: "Session cards", width: 760, fixtures, why: "Child to parent in one click; the parent shows how many children it has.",
      proposed: <Stage h={460}><Cards rings /></Stage> },
    { title: "First delegation from this machine", width: 640, fixtures, why: "Asked once per session, because it copies the repository to another machine.",
      steps: [
        { label: "asked", proposed: <Stage h={230}><ThemeProvider><Fix n="5" tip="Names files, repo and machine" block><Approval /></Fix></ThemeProvider></Stage> },
        { label: "answered", proposed: <Stage h={230}><ThemeProvider><Approval answered /></ThemeProvider></Stage> },
      ] },
    { title: "Phone - tree A", phone: true, fixtures, why: "Indent stays small so names keep their room.", proposed: <Stage h={1000}><Card><TasksPage layout="open" /></Card></Stage> },
    { title: "Phone - tree B", phone: true, fixtures, why: "Same rows, folded.", proposed: <Stage h={620}><Card><TasksPage layout="folded" /></Card></Stage> },
  ],
};
export default mock;
