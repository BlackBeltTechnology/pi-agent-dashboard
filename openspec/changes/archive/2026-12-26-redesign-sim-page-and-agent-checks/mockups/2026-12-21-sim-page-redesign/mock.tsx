// Redesign of the Self-Improvement Memory folder page (`/folder/:encodedCwd/sim`).
//  - Current  = the SHIPPED `SimPageView` on this repo's real records.
//  - Proposed = `parts.tsx` SimPageNext: one list by next action, one readable note, one main button.
// Needs new backend behaviour when built: a "Don't share" review decision, "Ask an agent to check" + "Let an agent fix it" (each starts a session on click; the check agent only suggests),
// and the record name for unapproved web-derived records (the route already sends it; the page hides it).
import { MobileProvider } from "@app/hooks/useMobile.tsx";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import { DashboardPage, locateSession } from "@locate/dashboard-page.tsx";
import { createSlotRegistry, PluginContextProvider } from "@rt/host.ts";
import { UiPrimitiveProvider } from "@rt/index.ts";
import { SlotPill } from "@rt/SlotPill.tsx";
import { type SimPageViewProps, SimPageView } from "@sim/client/SimPageView.tsx";
import { mdiHistory } from "@mdi/js";
import { Fix, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { CWD, DATA, DRAFTS, MVN_ID, PARTIAL_ID, PROBLEMS, WEB_ID } from "./data.ts";
import { type Ring, SimPageNext, type Suggestion } from "./parts.tsx";

const noop = () => {};
const H = 800;

function Host({ children }: { children: ReactNode }) {
  const primitives = useMemo(() => createHostPrimitiveRegistry(), []);
  const registry = useMemo(() => createSlotRegistry(), []);
  return (
    <UiPrimitiveProvider value={primitives}>
      <PluginContextProvider registry={registry} connectionStatus="connected">{children}</PluginContextProvider>
    </UiPrimitiveProvider>
  );
}

function Today({ id, tab: first = "problems" }: { id?: string; tab?: SimPageViewProps["tab"] }) {
  const [tab, setTab] = useState(first);
  const [sel, setSel] = useState(id);
  return (
    <SimPageView folderName="pi-agent-dashboard" scope="project" onScope={noop} tab={tab} onTab={setTab} data={DATA}
      selected={PROBLEMS.find((p) => p.id === sel)} onSelect={setSel} drafts={DRAFTS} onSaveGlobs={noop} onObserve={noop} onBack={noop}
      timeline={{ mark: noop, revert: noop, approve: noop, merge: noop }}
      review={{ link: async () => {}, dismiss: noop, approve: noop, open: setSel }} />
  );
}

const box = (el: ReactNode, h = H) => <Host><div style={{ height: h }}>{el}</div></Host>;
const today = (tip: string, el: ReactNode) => box(<Issue n={1} tip={tip} block><div style={{ height: H - 8 }}>{el}</div></Issue>);
const only = (...ns: number[]): Ring => (n, tip, el) => (ns.includes(n) ? <Fix n={n} tip={tip} block>{el}</Fix> : el);
const next = (props: Partial<Parameters<typeof SimPageNext>[0]>, h = H) => box(<SimPageNext problems={PROBLEMS} drafts={DRAFTS} {...props} />, h);

function Pill() {
  const [, navigate] = useLocation();
  return (
    <SlotPill glyph={mdiHistory} accent="purple" label="Agent fixes" activateTestId="folder-sim-open" activateTitle="Open agent fixes" onActivate={() => navigate("/folder/x/sim")}>
      <span className="text-[12px] tabular-nums">5 need you</span>
    </SlotPill>
  );
}
// Sample agent answer (not a recorded run).
const TASKS_ID = "p-e5347e5b6943";
const FAILS: Suggestion = {
  result: "missed",
  reason: "Agents still tick several tasks at once in later sessions, so the new rule alone is not enough.",
  next: "Add a check that warns the agent when one edit ticks more than one task.",
};
// True on 2026-12-21: no mvnw / pom.xml in the repo, and worktreeInit runs pnpm.
const OUTDATED: Suggestion = {
  result: "inconclusive", outdated: true,
  reason: "The command fails because this repo has no mvnw file. The worktreeInit setting now uses pnpm instead of Maven, so this change is no longer in place.",
};
const SESSIONS = [locateSession("s-main", "Redesign the SIM page", CWD), locateSession("s-docs", "Archive shipped changes", CWD)];
const page = (phone?: boolean) => (
  <DashboardPage phone={phone} sessions={SESSIONS} part={<div />} folderSection={() => <Pill />}
    overlay={{ path: "/folder/:cwd/sim", part: <SimPageNext problems={PROBLEMS} drafts={DRAFTS} /> }} />
);
const walk = [
  { say: "Click Agent fixes under the folder", target: "folder-sim-open", act: "click" as const, expect: "sim-page-next" },
  { say: "the Agent fixes page", target: "sim-page-next", act: "spot" as const },
];

const mock: Mock = {
  title: "Self-improvement memory - page redesign",
  category: "Plugins",
  locate: {
    width: 1240, height: 760, page: page(), script: walk,
    phone: { page: <MobileProvider>{page(true)}</MobileProvider>, script: walk },
  },
  frames: [
    {
      title: "A fix that needs approval", width: 1240,
      why: "The screen from your screenshot, on the same record.",
      current: today("List overlaps detail, name hidden, no clear action", <Today id={WEB_ID} />),
      proposed: next({ initial: WEB_ID, ring: only(1, 2, 3, 4, 5, 6) }),
    },
    {
      title: "A fix nobody has checked", width: 1240,
      why: "\"Pending\" and \"hit rate n/a\" become a question you can answer.",
      current: today("Pending, with no way to find out", <Today id={MVN_ID} />),
      proposed: next({ initial: MVN_ID, ring: only(7) }),
    },
    {
      title: "Changes without a note", width: 1240,
      why: "The Review tab goes away. Its items join the one list.",
      current: today("Second list, partly repeats the first", <Today tab="review" />),
      proposed: next({ initial: "drafts", ring: only(2) }),
    },
    {
      title: "Approve, then answer", width: 1240,
      why: "Play it: the fix moves through the list as you act on it.",
      proposed: next({ initial: WEB_ID }),
      script: [
        { say: "Share the note with agents", target: "fix-approve", act: "click" },
        { say: "It now waits for a result", target: `fix-row-${WEB_ID}`, act: "hover" },
        { say: "You know it worked", target: "answer-1-fixed", act: "click" },
        { say: "It is finished", target: `fix-row-${WEB_ID}`, act: "hover" },
      ],
    },
    {
      title: "One of two checks answered", width: 1240,
      why: "Today this record shows \"1 pending\" next to \"hit rate 100%\".",
      proposed: next({ initial: PARTIAL_ID, ring: only(7) }),
    },
    {
      title: "An agent looks into it", width: 1240,
      why: "Play it: the agent checks, suggests a result and a next step. You decide. The agent's answer is sample data.",
      proposed: next({ initial: TASKS_ID, suggestion: FAILS }),
      script: [
        { say: "Ask an agent to check", target: "run-1", act: "click", expect: "agent-1-running" },
        { say: "Read what it suggests", target: "agent-1-suggestion", act: "hover" },
        { say: "Let an agent fix it", target: "agent-1-fix", act: "click", expect: "agent-1-running" },
      ],
    },
    {
      title: "The agent's suggestion", width: 1240,
      why: "The same step, standing still.",
      proposed: next({ initial: TASKS_ID, suggestion: FAILS, agentStart: "suggested", ring: only(7) }),
    },
    {
      title: "The note is out of date", width: 1240,
      why: "Nothing to fix: the agent found that the change is already gone.",
      proposed: next({ initial: MVN_ID, suggestion: OUTDATED, agentStart: "suggested", ring: only(7) }),
    },
    {
      title: "The command came from another computer", width: 1240,
      why: "Notes are shared through git. You see the command before an agent runs it here.",
      proposed: next({ initial: MVN_ID, agentStart: "confirm", ring: only(7) }),
    },
    { title: "No fixes yet", width: 1240, why: "Explains when the first note appears.", proposed: next({ empty: true }, 320) },
    { title: "Phone - list", phone: true, why: "The list comes first; tap a fix to read it.", proposed: next({}, 760) },
    { title: "Phone - one fix", phone: true, why: "The fix fills the screen, with a way back to the list.", proposed: next({ initial: WEB_ID }, 760) },
  ],
};
export default mock;
