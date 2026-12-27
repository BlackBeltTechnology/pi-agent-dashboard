// Panels and actions for a session that runs on a worker. See change: add-worker-session-broker.
import { DashboardPage, locateSession, sessionTarget } from "@locate/dashboard-page.tsx";
import { Fix, Issue, type Mock } from "mock-site/kit";
import type { ReactNode } from "react";
import { Chat, SessionView } from "./chat.tsx";
import { EndedHeader, KillNotices, LeftoverDialog, OtherWorkerDialog, Pane, Shell, treeFixtures } from "./parts.tsx";

const REPO = "/Users/dev/Projects/pi-agent-dashboard";
const run = locateSession("s-remote", "Fix flaky bridge reconnect test", REPO, { originDeviceId: "node-5", gitBranch: "pi/t-7c1e04" });
const ended = locateSession("s-ended", "Fix flaky bridge reconnect test", REPO, { originDeviceId: "node-5", status: "ended", gitBranch: "pi/t-7c1e04", sessionFile: "/kept/transcript.jsonl" });
const local = locateSession("s-local", "Calm sidebar rows", REPO, { gitBranch: "develop" });
const Page = ({ phone }: { phone?: boolean }) => <DashboardPage phone={phone} sessions={[run, local]} part={<Shell h={phone ? 560 : 640}>{phone ? <Pane narrow /> : <SessionView />}</Shell>} />;
const Center = ({ children }: { children: ReactNode }) => <div className="flex justify-center p-4">{children}</div>;
const walk = [
  { say: "Open the worker session", target: sessionTarget("s-remote"), act: "click" as const, expect: "worker-pane" },
  { say: "files, terminal and preview", target: "worker-pane", act: "spot" as const },
];

const mock: Mock = {
  title: "Worker sessions - files, terminal, preview, continue",
  category: "Sessions",
  change: "add-worker-session-broker",
  locate: { page: <Page />, width: 1280, height: 740, fixtures: treeFixtures, script: walk, phone: { page: <Page phone />, fixtures: treeFixtures, script: walk } },
  frames: [
    {
      title: "Worker session: chat and panel", width: 1180, fixtures: treeFixtures, why: "The chat works through change 1 and stays as it is. New is the panel beside it.",
      current: <Shell h={560}><Issue n={1} tip="Chat only, no files or terminal" block><div className="flex h-[556px] flex-col"><SessionView panel={false} /></div></Issue></Shell>, proposed: <Shell h={560}><SessionView ring="1" /></Shell>,
    },
    {
      title: "Terminal and preview", width: 860, fixtures: treeFixtures, why: "A preview port is the container's port, never a port of this machine.",
      proposed: <Shell h={340}><Pane /></Shell>,
      script: [
        { say: "Terminal on the worker", target: "tab-terminal", act: "click", expect: "worker-terminal" },
        { say: "Preview from the container", target: "tab-preview", act: "click", expect: "worker-preview" },
        { say: "the address says where it is", target: "worker-preview", act: "spot" },
      ],
    },
    { title: "Worker offline", width: 860, fixtures: treeFixtures, why: "The session itself isn't lost, so the text says that first.", proposed: <Shell h={340}><Pane state="offline" ring="3" /></Shell> },
    { title: "Older worker", width: 860, fixtures: treeFixtures, why: "Sessions still run on an older worker.", proposed: <Shell h={340}><Pane state="old" ring="4" /></Shell> },
    {
      title: "Continue an ended session", width: 860, why: "Resume starts a new session with the same conversation, from the last returned commit.",
      current: <Shell h={110}><Issue n={5} tip="No way to go on" block><EndedHeader session={ended} /></Issue></Shell>,
      proposed: <Shell h={110}><Fix n={5} tip="Same buttons as a local session" block><EndedHeader session={ended} proposed /></Fix></Shell>,
    },
    { title: "Unsaved files on the worker", width: 560, why: "Names the files before anything starts.", proposed: <Shell h={350}><Center><Fix n={6} tip="Nothing is lost silently" block><LeftoverDialog /></Fix></Center></Shell> },
    { title: "Its worker is offline", width: 560, why: "The project is never sent to another machine without asking.", proposed: <Shell h={230}><Center><Fix n={7} tip="Asks before using another machine" block><OtherWorkerDialog /></Fix></Center></Shell> },
    { title: "Force kill", width: 560, why: "Success is only reported when the worker confirmed it.", proposed: <Shell h={210}><div className="p-4"><Fix n={8} tip="Stopping, then not confirmed" block><KillNotices /></Fix></div></Shell> },
    { title: "Phone - chat", phone: true, fixtures: treeFixtures, why: "Chat first, as for a local session. The panel opens over it.", proposed: <Shell h={560}><Chat /></Shell> },
    { title: "Phone - terminal", phone: true, fixtures: treeFixtures, why: "Tabs scroll sideways, 44 px high.", proposed: <Shell h={560}><Fix n={10} tip="Worker name in the tab" block><div className="flex h-[540px] flex-col"><Pane start="terminal" narrow /></div></Fix></Shell> },
  ],
};
export default mock;
