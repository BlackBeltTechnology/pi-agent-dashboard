// DECISION: resolve the KB's stale AGENTS.md rows from the KB slot, in a visible session with parallel fast-model agents.
//  - Current  = the SHIPPED `FolderKbSection`: the ⚠ N stale marker is a passive fact inside the pill (the pill opens the KB page).
//  - Proposed = on worktree session cards the stale count is its own button beside the pill; the sidebar pill is unchanged
//    (state-only, opens the KB page) and the KB page has a Resolve… row (user decision 2026-12-08). Click -> confirm (real `Dialog`, what plugins get as `ui:dialog`) -> Start session -> a new session
//    "KB: resolve 37 stale rows" starts in the same folder (visible in the sidebar; you stay where you are, a toast offers
//    Open). It runs `kb dox triage`, fans the rows out to fast-role agents 8 at a time (read-only), applies the rewrites,
//    re-acknowledges the checked rows and leaves the diff uncommitted. (User decisions 2026-12-08: toast, not auto-open; 8.)
//  - While that session runs, the button spins and opens it instead of asking again (one resolver per folder).
// See change: redesign-kb-folder-page-and-stale-resolver.
import { FolderKbSection } from "@kb/client/FolderKbSection.tsx";
import { DashboardPage, locateSession, sessionTarget } from "@locate/dashboard-page.tsx";
import { MobileProvider } from "@app/hooks/useMobile.tsx";
import { NextPhone } from "@locate/settings-next.tsx";
import { Toast } from "@app/components/primitives/Toast.tsx";
import { Fix, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";
import { CWD, kbFixtures, TRIAGE, WT_CWD } from "../2026-12-08-kb-folder-page/data.ts";
import {
  Host, KbFolderPage, KbFolderSettings, ProposedKbSlot, ResolveBody, ResolveDialog, type ResolveVariant,
} from "../2026-12-08-kb-folder-page/parts.tsx";

const SESSIONS = [
  locateSession("s-main", "Redesign KB folder page", CWD, { piVersion: "0.74.2" }),
  locateSession("s-docs", "Docs: composer dock", CWD, { piVersion: "0.74.2" }),
];
/** The Locate page clock (LOCATE_NOW), so card ages read "42m". */
const CLOCK = "2026-11-27T10:00:00Z";
const RESOLVER_NAME = `KB: resolve ${TRIAGE.withDiff} stale rows`;
const RESOLVER = locateSession("s-kb", RESOLVER_NAME, CWD, { piVersion: "0.74.2", status: "streaming", tokensIn: 4_200, tokensOut: 310, cost: 0.01 });

/** What the spawned session shows first (chat stand-in: the resolver skill's opening turn). */
function ResolverChat() {
  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden bg-[var(--bg-primary)] p-4 text-sm" data-testid="kb-resolver-chat">
      <div className="max-w-[70%] self-end rounded-xl bg-[var(--bg-tertiary)] px-3 py-2 font-mono text-[12px] text-[var(--text-primary)]">/skill:dox-resolve-stale --confirmed</div>
      <div className="max-w-[85%] rounded-xl border border-[var(--border-secondary)] px-3 py-2 text-[var(--text-primary)]">
        {TRIAGE.stale} stale rows: {TRIAGE.withDiff} with a recorded version, {TRIAGE.noBaseline} without (left stale for you).
        Checking {TRIAGE.withDiff} rows in 8 batches, 8 agents at a time on the fast model.
      </div>
      <div className="max-w-[85%] rounded-xl border border-[var(--border-secondary)] px-3 py-2 text-[12px] text-[var(--text-secondary)]" data-testid="kb-resolver-progress">
        Agents: 6 running · 2 done · 0 queued
      </div>
    </div>
  );
}

/** Sidebar + page with the proposed slot. Start session adds the resolver session (visible in the sidebar) and shows
 *  a toast with Open; you stay where you are. Open (or the spinning stale button) shows the session. */
function Flow({ phone, variant = "ready" }: { phone?: boolean; variant?: ResolveVariant }) {
  const [ask, setAsk] = useState(false);
  const [kbOpen, setKbOpen] = useState(false);
  const [started, setStarted] = useState(false);
  const [opened, setOpened] = useState(false);
  const [toast, setToast] = useState(false);
  const sessions = started ? [RESOLVER, ...SESSIONS] : SESSIONS;
  const open = () => { setToast(false); setKbOpen(false); setOpened(true); };
  // Sidebar pill (unchanged: in-pill stale marker) opens the KB page; its Stale rows item offers Resolve… / Open session.
  const kbPage = (
    <div className="absolute inset-0 z-raised bg-[var(--bg-primary)]" data-testid="kb-page-overlay">
      <KbFolderSettings page={<KbFolderPage resolving={started} onResolve={() => (started ? open() : setAsk(true))} />} />
    </div>
  );
  const page = (
    <DashboardPage
      key={opened ? "opened" : started ? "started" : "before"}
      phone={phone}
      sessions={sessions}
      open={opened ? RESOLVER.id : undefined}
      part={<ResolverChat />}
      folderSection={(cwd) => cwd === CWD
        ? <ProposedKbSlot placement="sidebar" onOpenPage={() => setKbOpen(true)} />
        : null}
    />
  );
  const body = (
    <div className="relative h-full">
      {page}
      {kbOpen && !opened && !phone && kbPage}
      {kbOpen && !opened && phone && <div className="absolute inset-0 z-raised bg-[var(--bg-primary)]"><NextPhone page="p-kb" setup={null} pages={{ "p-kb": <KbFolderPage resolving={started} onResolve={() => (started ? open() : setAsk(true))} /> }} /></div>}
      <ResolveDialog open={ask} variant={variant} onClose={() => setAsk(false)} onStart={() => { setAsk(false); setStarted(true); setToast(true); }} />
      <Toast
        messages={toast ? [{ id: 1, variant: "success", noAutoDismiss: true, text: `Started "${RESOLVER_NAME}"`, action: { label: "Open", onClick: open } }] : []}
        onDismiss={() => setToast(false)}
      />
    </div>
  );
  return phone ? <MobileProvider>{body}</MobileProvider> : body;
}

/** A worktree session card's KB row (surroundings shared by both panes; the slot itself is the shipped / proposed part). */
const cardBox = (slot: ReactNode) => (
  <div className="bg-[var(--bg-primary)] p-4">
    <div className="w-[300px] rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-2.5" data-testid="card-stand-in">
      <div className="mb-2 truncate text-[13px] font-semibold text-[var(--text-primary)]">Redesign KB folder page</div>
      <div className="mb-2 truncate font-mono text-[11px] text-[var(--text-secondary)]">.worktrees/os-redesign-kb-folder-page</div>
      {slot}
    </div>
  </div>
);
const sidebarBox = (slot: ReactNode) => (
  <div className="bg-[var(--bg-primary)] p-4">
    <div className="w-[264px] rounded-lg border border-[var(--border-primary)] bg-[var(--bg-primary)] p-2" data-testid="sidebar-stand-in">
      <div className="mb-2 px-1 text-[12px] font-semibold text-[var(--text-secondary)]">pi-agent-dashboard</div>
      {slot}
    </div>
  </div>
);

/** Proposed slot that opens the real confirm on click. */
function SlotWithConfirm({ placement, n }: { placement: "card" | "sidebar"; n: number }) {
  const [ask, setAsk] = useState(false);
  return (
    <>
      <ProposedKbSlot placement={placement} onResolve={() => setAsk(true)} wrapStale={(el) => <Fix n={n} tip="Stale count is a button">{el}</Fix>} />
      <ResolveDialog open={ask} onClose={() => setAsk(false)} />
    </>
  );
}

function StateCard({ n, tip, title, variant }: { n: number; tip: string; title: string; variant: ResolveVariant }) {
  return (
    <div className="w-[440px]">
      <div className="mb-2 pl-7 text-[12px] font-semibold text-[var(--text-secondary)]">{title}</div>
      <Fix n={n} tip={tip} block>
        <div className="rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-4" data-testid={`kb-resolve-state-${variant}`}>
          <div className="mb-3 text-base font-semibold text-[var(--text-primary)]">Resolve {TRIAGE.stale} stale rows?</div>
          <ResolveBody variant={variant} />
        </div>
      </Fix>
    </div>
  );
}

const mock: Mock = {
  title: "Knowledge base - resolve stale rows",
  category: "Knowledge base",
  locate: {
    width: 1200,
    height: 720,
    // Fixture panes run in their own document, so the portalled (fixed) dialog stays inside the pane.
    fixtures: kbFixtures(),
    clockAt: CLOCK,
    page: <Flow />,
    script: [
      { say: "Click the folder's Knowledge base pill", target: "folder-kb-open-settings", act: "click", expect: "kb-resolve-open" },
      { say: "Resolve… on the Stale rows item", target: "kb-resolve-open", act: "click", expect: "kb-resolve-dialog" },
      { say: "the confirm before a session starts", target: "kb-resolve-dialog", act: "spot" },
    ],
    phone: {
      fixtures: kbFixtures(),
      clockAt: CLOCK,
      page: <Flow phone />,
      script: [
        { say: "Tap the folder's Knowledge base pill", target: "folder-kb-open-settings", act: "click", expect: "kb-resolve-open" },
        { say: "Resolve… on the Stale rows item", target: "kb-resolve-open", act: "click", expect: "kb-resolve-dialog" },
        { say: "the confirm before a session starts", target: "kb-resolve-dialog", act: "spot" },
      ],
    },
  },
  frames: [
    {
      title: "Worktree session card - KB row",
      width: 760,
      fixtures: kbFixtures(),
      why: "Today ⚠ 37 is a passive part of the pill. It becomes its own button that asks before anything runs.",
      surroundings: cardBox,
      current: (
        <Issue n={1} tip="Stale marker is not clickable on its own">
          <Host><FolderKbSection folder={{ cwd: WT_CWD } as never} placement="card" /></Host>
        </Issue>
      ),
      proposed: <SlotWithConfirm placement="card" n={1} />,
      script: [
        { say: "Click the stale count", target: "kb-stale-resolve", act: "click", expect: "kb-resolve-dialog" },
        { say: "the confirm", target: "kb-resolve-dialog", act: "hover" },
        { say: "Cancel closes it", target: "kb-resolve-cancel", act: "click", expect: (d: ParentNode) => !d.querySelector('[data-testid="kb-resolve-dialog"]') },
      ],
    },
    {
      title: "Sidebar folder - KB pill",
      width: 760,
      fixtures: kbFixtures(),
      why: "Sidebar unchanged (state-only pills): the marker stays in the pill, which opens the KB page with Resolve…",
      surroundings: sidebarBox,
      current: <Host><FolderKbSection folder={{ cwd: CWD } as never} placement="sidebar" /></Host>,
      proposed: <Fix n={1} tip="Pill title now says 37 stale"><ProposedKbSlot placement="sidebar" /></Fix>,
    },
    {
      title: "Start session - a visible resolver session opens",
      width: 1200,
      fixtures: kbFixtures(),
      clockAt: CLOCK,
      why: "Start spawns a session in this folder, shown in the sidebar; you stay put, a toast offers Open once it is known.",
      proposed: <div style={{ height: 720 }}><Flow /></div>,
      script: [
        { say: "Open the folder's Knowledge base page", target: "folder-kb-open-settings", act: "click", expect: "kb-resolve-open" },
        { say: "Resolve…", target: "kb-resolve-open", act: "click", expect: "kb-resolve-dialog" },
        { say: "Start session", target: "kb-resolve-start", act: "click", expect: sessionTarget(RESOLVER.id) },
        { say: "the new session in the sidebar", target: sessionTarget(RESOLVER.id), act: "hover" },
        { say: "the page now says Open session", target: "kb-resolve-open", act: "hover" },
        { say: "Open from the toast", target: "toast-action", act: "click", expect: "kb-resolver-chat" },
        { say: "its progress", target: "kb-resolver-progress", act: "hover" },
      ],
    },
    {
      title: "KB page - Stale rows row",
      width: 1180,
      why: "The KB page has the same action in its Index section; while a resolver runs it opens the session.",
      steps: [
        { label: "stale", proposed: <div style={{ height: 520 }}><KbFolderSettings page={<KbFolderPage ring={{ stale: (el) => <Fix n={1} tip="Resolve… opens the confirm" block>{el}</Fix> }} />} /></div> },
        { label: "resolving", proposed: <div style={{ height: 520 }}><KbFolderSettings page={<KbFolderPage resolving ring={{ stale: (el) => <Fix n={2} tip="Running: Open session" block>{el}</Fix> }} />} /></div> },
      ],
    },
    {
      title: "Confirm - states",
      width: 1000,
      why: "What the confirm says before a spawn. Start session is disabled when there is nothing it can do or no way to run it.",
      proposed: (
        <div className="flex flex-wrap gap-4 bg-[var(--bg-primary)] p-4">
          <StateCard n={1} variant="ready" title="Ready" tip="Rows, model, parallelism, no commit" />
          <StateCard n={2} variant="no-fast-role" title="No fast model" tip="Disabled; link to Default model & roles" />
          <StateCard n={3} variant="no-baseline-only" title="Only rows without a recorded version" tip="Disabled; nothing to check automatically" />
          <StateCard n={4} variant="offline" title="Offline" tip="Disabled until reconnected" />
          <StateCard n={5} variant="counting" title="Counting" tip="Disabled until the summary answers" />
          <StateCard n={6} variant="no-subagents" title="No subagents extension" tip="Disabled; names the extension" />
          <StateCard n={7} variant="low-limit" title="Subagent limit below 8" tip="Runs at the limit; link to raise it" />
          <StateCard n={8} variant="failed" title="Counting failed" tip="Error + Retry; Start disabled" />
        </div>
      ),
    },
    {
      title: "Phone",
      phone: true,
      fixtures: kbFixtures(),
      clockAt: CLOCK,
      why: "On a phone: pill → KB page → Resolve… → the same confirm, full width.",
      proposed: <div style={{ height: 700 }}><Flow phone /></div>,
      script: [
        { say: "Tap the KB pill", target: "folder-kb-open-settings", act: "click", expect: "kb-resolve-open" },
        { say: "Resolve…", target: "kb-resolve-open", act: "click", expect: "kb-resolve-dialog" },
        { say: "the confirm", target: "kb-resolve-dialog", act: "hover" },
      ],
    },
  ],
};
export default mock;
