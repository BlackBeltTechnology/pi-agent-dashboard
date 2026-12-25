// Run a session on another machine: "Run on" in the two spawn surfaces, the worker pill on session cards, and
// Settings > Workers. Real client components; new parts are injected next to the shipped ones (./parts.tsx).
// See change: add-remote-worker-delegation.
import { DashboardPage, locateSession } from "@locate/dashboard-page.tsx";
import har from "@locate/settings.har.json";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";
import { git, gitFixtures, REPO, TASK } from "./data.ts";
import { SettingsWithWorkers, SpawnTray, WorkerPill, WorkersPage, WorktreeDialog } from "./parts.tsx";

const settingsFixtures = (): Fixtures => ({ http: git(), har });
const Stage = ({ h, children }: { h: number; children: ReactNode }) => <div style={{ height: h }} className="bg-[var(--bg-primary)] text-[var(--text-primary)]">{children}</div>;

const local = locateSession("s-local", "Calm sidebar rows", REPO, { gitBranch: "develop" });
const remote = (cwd: string) => locateSession("s-remote", "Fix flaky bridge reconnect test", cwd, { status: "streaming", originDeviceId: "node-5", gitBranch: `pi/${TASK}` });
const lost = locateSession("s-lost", "Port session export to streams", REPO, { originDeviceId: "home-imac", gitBranch: "pi/t-51aa90" });
const Part = () => <div />;

/** The dashboard with the folder's spawn buttons; "New Worktree" opens the dialog. */
function Page({ phone }: { phone?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <DashboardPage phone={phone} sessions={[local]} part={<Part />} folderSection={() => <SpawnTray proposed onWorktree={() => setOpen(true)} />} />
      {open ? <WorktreeDialog proposed onClose={() => setOpen(false)} /> : null}
    </>
  );
}
const walk = [
  { say: "New Worktree", target: "folder-spawn-worktree-btn", act: "click" as const, expect: "run-on" },
  { say: "Run on", target: "run-on", act: "click" as const, expect: "run-on-menu" },
  { say: "where a session runs", target: "run-on-menu", act: "spot" as const },
];

const mock: Mock = {
  title: "Run on a worker - spawn, session card, settings",
  category: "Sessions",
  change: "add-remote-worker-delegation",
  locate: { page: <Page />, height: 760, fixtures: gitFixtures, script: walk, phone: { page: <Page phone />, fixtures: gitFixtures, script: walk } },
  frames: [
    {
      title: "New Worktree dialog", width: 760, fixtures: gitFixtures, why: "Local stays the default, so nothing changes until a worker is picked. Hidden when no worker is paired.",
      current: <Stage h={720}><WorktreeDialog ring="1" /></Stage>, proposed: <Stage h={720}><WorktreeDialog proposed ring="1" /></Stage>,
    },
    {
      title: "Dialog with a worker picked", width: 760, fixtures: gitFixtures, why: "Worktree list, path and new-branch fields don't apply on a worker, so they go. The note says what is sent.",
      proposed: <Stage h={640}><WorktreeDialog proposed ring="2" /></Stage>,
      script: [
        { say: "Open Run on", target: "run-on", act: "click", expect: "run-on-menu" },
        { say: "Full and offline say why", target: "run-on-studio-mac", act: "hover" },
        { say: "Pick node-5", target: "run-on-node-5", act: "click", expect: "run-on-submit" },
        { say: "what is sent and what comes back", target: "run-on-note", act: "spot" },
      ],
    },
    {
      title: "New Session menu", width: 420, fixtures: gitFixtures, why: "Same list in the menu that already holds agent and model. This way sends uncommitted work too.",
      proposed: <Stage h={520}><div className="w-[300px] p-3"><SpawnTray proposed ring /></div></Stage>,
      script: [
        { say: "Open the menu", target: "folder-spawn-session-btn-chevron", act: "click", expect: "run-on-node-5" },
        { say: "Pick node-5", target: "run-on-node-5", act: "click", expect: "tray-target" },
        { say: "uncommitted changes are included", target: "tray-note", act: "spot" },
      ],
    },
    {
      title: "Session cards", width: 760, fixtures: gitFixtures, why: "A delegated session sits under its project, not under a folder that only exists on the worker.",
      current: <Stage h={460}><Issue n="4" tip="Own folder, named after a task id" block><div style={{ height: 456 }}><DashboardPage sessions={[local, remote(`/home/pi/tasks/${TASK}`)]} part={<Part />} /></div></Issue></Stage>,
      proposed: <Stage h={460}><DashboardPage sessions={[local, remote(REPO), lost]} part={<Part />} /><WorkerPill session="s-remote" worker="node-5" ring="4a" /><WorkerPill session="s-lost" worker="home-imac" offline ring="4b" /></Stage>,
    },
    {
      title: "The worker filled up meanwhile", width: 760, fixtures: gitFixtures, why: "The slot can go between opening the dialog and starting. The dialog stays open.",
      proposed: <Stage h={560}><WorktreeDialog proposed start="node-5" error ring="5" /></Stage>,
    },
    {
      title: "Settings - Workers", width: 1100, fixtures: settingsFixtures, why: "Machines, their tasks and each project's container image on one page, beside Other dashboards.",
      proposed: <Stage h={820}><SettingsWithWorkers start ring /></Stage>,
    },
    {
      title: "Settings - no worker yet", width: 1100, fixtures: settingsFixtures, why: "The empty page is the setup guide.",
      proposed: <Stage h={460}><SettingsWithWorkers start empty ring /></Stage>,
    },
    { title: "Phone - worker picked", phone: true, fixtures: gitFixtures, why: "Same dialog, 44 px targets.", proposed: <Stage h={700}><WorktreeDialog proposed start="node-5" ring="8" /></Stage> },
    { title: "Phone - Workers page", phone: true, fixtures: gitFixtures, why: "The page content as the phone settings show it.", proposed: <Stage h={900}><Fix n={9} tip="Names stay readable" block><div className="bg-[var(--bg-secondary)] p-4"><WorkersPage /></div></Fix></Stage> },
  ],
};
export default mock;
