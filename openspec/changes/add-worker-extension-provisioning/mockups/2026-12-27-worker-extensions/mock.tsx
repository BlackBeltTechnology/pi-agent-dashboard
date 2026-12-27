// Extensions on workers: what goes along (dialog), the setup step (pending card), what is missing (session card).
// Builds on the accepted design of add-remote-worker-delegation (./core.tsx). See change: add-worker-extension-provisioning.
import { DashboardPage, locateSession } from "@locate/dashboard-page.tsx";
import { SettingsNotice } from "@rt/settings-fields.tsx";
import { Fix, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";
import { SpawnTray, WorkerPill, WorktreeDialog } from "./core.tsx";
import { gitFixtures, REPO, TASK } from "./data.ts";
import { CardLine, ExtensionSummary, SetupCard } from "./parts.tsx";

const Stage = ({ h, children }: { h: number; children: ReactNode }) => <div style={{ height: h }} className="bg-[var(--bg-primary)] text-[var(--text-primary)]">{children}</div>;
const worker = (id: string, name: string, on: string) => locateSession(id, name, REPO, { originDeviceId: on, gitBranch: `pi/${TASK}` });
const A = worker("s-kb", "Fix flaky bridge reconnect test", "node-5");
const B = worker("s-old", "Rewrite docs search index", "studio-mac");
const local = locateSession("s-local", "Calm sidebar rows", REPO, { gitBranch: "develop" });

function Page({ phone }: { phone?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <DashboardPage phone={phone} sessions={[local]} part={<div />} folderSection={() => <SpawnTray proposed onWorktree={() => setOpen(true)} />} />
      {open ? <WorktreeDialog proposed onClose={() => setOpen(false)} extra={<ExtensionSummary />} /> : null}
    </>
  );
}
function Blocked() {
  const [stop, setStop] = useState(true);
  return <WorktreeDialog proposed start="node-5" blocked={stop} extra={<ExtensionSummary blocked={stop} onWithout={() => setStop(false)} ring="3" />} />;
}
const walk = [
  { say: "New Worktree", target: "folder-spawn-worktree-btn", act: "click" as const, expect: "run-on" },
  { say: "Run on", target: "run-on", act: "click" as const, expect: "run-on-menu" },
  { say: "Pick a worker", target: "run-on-node-5", act: "click" as const, expect: "ext-summary" },
  { say: "what goes along", target: "ext-summary", act: "spot" as const },
];
const Cards = ({ children }: { children: ReactNode }) => <div className="w-[300px] p-3">{children}</div>;

const mock: Mock = {
  title: "Extensions on a worker - dialog, setup, missing tools",
  category: "Sessions",
  change: "add-worker-extension-provisioning",
  locate: { page: <Page />, height: 760, fixtures: gitFixtures, script: walk, phone: { page: <Page phone />, fixtures: gitFixtures, script: walk } },
  frames: [
    {
      title: "Dialog with a worker picked", width: 760, fixtures: gitFixtures, why: "One line for the extensions. Another repository that leaves this machine is always named.",
      current: <Stage h={640}><Issue n={1} tip="Says nothing about kb or packages" block><div style={{ height: 636 }}><WorktreeDialog proposed start="node-5" /></div></Issue></Stage>,
      proposed: <Stage h={640}><WorktreeDialog proposed start="node-5" extra={<ExtensionSummary ring="1" />} /></Stage>,
    },
    {
      title: "All extensions", width: 760, fixtures: gitFixtures, why: "What is left out says why. A switch is remembered for this project.",
      proposed: <Stage h={820}><WorktreeDialog proposed start="node-5" extra={<ExtensionSummary ring="2" />} /></Stage>,
      script: [
        { say: "Show all", target: "ext-toggle", act: "click", expect: "ext-list" },
        { say: "Switch pi-flows off", target: "ext-pi-flows", act: "click", expect: (d) => !d.querySelector('[data-testid="ext-also-sent"]') },
        { say: "left out, with the reason", target: "ext-left", act: "spot" },
      ],
    },
    {
      title: "A project extension can't work", width: 760, fixtures: gitFixtures, why: "Start is off until the script is reviewed or kb is switched off for this start.",
      proposed: <Stage h={700}><Blocked /></Stage>,
      script: [{ say: "Start is off", target: "ext-blocked", act: "hover" }, { say: "Start without kb", target: "ext-without", act: "click", expect: (d) => !d.querySelector('[data-testid="ext-blocked"]') }, { say: "Start works again", target: "run-on-submit", act: "spot" }],
    },
    {
      title: "Card while setting up", width: 420, why: "Setup can take minutes, as for a new local worktree. The card names the step.",
      current: <Stage h={140}><Cards><Issue n={4} tip="No step, no time" block><SetupCard /></Issue></Cards></Stage>,
      proposed: <Stage h={140}><Cards><Fix n={4} tip="Step and time" block><SetupCard proposed /></Fix></Cards></Stage>,
    },
    {
      title: "Session cards", width: 760, fixtures: gitFixtures, why: "Only problems get a line. A session with everything it needs looks as before.",
      proposed: (
        <Stage h={420}>
          <DashboardPage sessions={[A, B, local]} part={<div />} />
          <WorkerPill session="s-kb" worker="node-5" /><WorkerPill session="s-old" worker="studio-mac" />
          <CardLine session="s-kb" warn ring="5a" tip="Names what is missing">kb did not load</CardLine>
          <CardLine session="s-old" ring="5b" tip="Older worker version">Only built-in tools: update the worker for extensions</CardLine>
        </Stage>
      ),
    },
    {
      title: "Setup failed", width: 760, why: "The agent never started, so nothing is lost. The end of the output is one click away.",
      proposed: (
        <Stage h={250}><div className="p-4"><Fix n={6} tip="Which extension, why, what next" block>
          <SettingsNotice tone="error">
            <p className="font-semibold">Not started on node-5: kb could not be set up</p>
            <p className="mt-1">The project's setup script ended with an error after 2 min 4 s.</p>
            <details className="mt-2"><summary className="focus-ring cursor-pointer text-[12px]">Last lines of the output</summary><pre className="mt-1 overflow-x-auto font-mono text-[12px]">{"ERR_PNPM_OUTDATED_LOCKFILE  Cannot install with \"frozen-lockfile\"\nbecause pnpm-lock.yaml is not up to date with package.json"}</pre></details>
          </SettingsNotice>
        </Fix></div></Stage>
      ),
    },
    { title: "Phone - all extensions", phone: true, fixtures: gitFixtures, why: "Same list, 44 px rows.", proposed: <Stage h={900}><WorktreeDialog proposed start="node-5" extra={<ExtensionSummary open ring="7" />} /></Stage> },
  ],
};
export default mock;
