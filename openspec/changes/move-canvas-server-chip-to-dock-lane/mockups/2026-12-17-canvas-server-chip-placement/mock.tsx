// Canvas server chip placement: today the declared-server chip takes its own row above the composer
// dock (pill, 44px min-height, own surface). Variants move it into existing rows. No animations: every
// frame is a static Current | Proposed picture.
// Real components: ComposerDock (real Processes lane from `session.processes`, extra lanes as DockLanes),
// CommandInput, CanvasServerChip (Current) inside a SplitWorkspaceProvider. The proposed chips are
// mock-local (`PreviewPill`, `PreviewTab`) styled from the dock's own tokens.
// Note: `DockLaneKey` has no "preview" key yet; variant A borrows the "queue" slot (lane order: after
// OpenSpec). A real change would add a "preview" key to `DOCK_LANE_ORDER`.
import { CanvasServerChip } from "@app/components/canvas/CanvasServerChip.tsx";
import { CommandInput } from "@app/components/chat/CommandInput.tsx";
import { ComposerDock } from "@app/components/chat/ComposerDock.tsx";
import type { DockLane, DockLaneKey } from "@app/components/chat/composer-dock-model.ts";
import { SplitWorkspaceProvider } from "@app/components/split/SplitWorkspaceContext.tsx";
import { COLLAPSED_BAR_PX } from "@app/lib/layout/chat-pane-row-class.ts";
import { DOCK_COLLAPSED_KEY_PREFIX } from "@app/lib/util/dock-collapsed.ts";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import { DashboardPage, locateSession, sessionTarget } from "@locate/dashboard-page.tsx";
import { UiPrimitiveProvider } from "@rt/index.ts";
import { mdiClose, mdiRobotOutline, mdiCheckboxMarkedOutline, mdiFileDocumentEditOutline, mdiOpenInNew, mdiServerNetwork, mdiViewDashboardOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, Issue, type Mock } from "mock-site/kit";
import type { ReactNode } from "react";

const noop = () => {};
const CWD = "/Users/robson/Project/keyconnect";
const primitives = createHostPrimitiveRegistry();
const CHIP = { kind: "server" as const, port: 4620, title: "KeyConnect admin mock" };
const HOST = `127.0.0.1:${CHIP.port}`;

const PROCESSES = [
  { pid: 4101, pgid: 4101, command: "npm run dev -- --port 4620", elapsedMs: 31 * 60_000 },
  { pid: 4188, pgid: 4188, command: "vitest --watch", elapsedMs: 22 * 60_000 },
  { pid: 4230, pgid: 4230, command: "tsc -w -p packages/admin", elapsedMs: 18 * 60_000 },
  { pid: 4302, pgid: 4302, command: "docker compose logs -f keycloak", elapsedMs: 9 * 60_000 },
];

/** Collapsed sessions (summary bar, as in the screenshot) vs expanded ones (lane rows). */
const COLLAPSED = ["s-main", "s-phone"];
try {
  for (const id of COLLAPSED) localStorage.setItem(`${DOCK_COLLAPSED_KEY_PREFIX}${id}`, "collapsed");
} catch {
  /* storage may be unavailable in a sandboxed frame */
}

const SESSIONS = [
  locateSession("s-main", "Group admins and admin plugin", CWD, { status: "streaming", processes: PROCESSES }),
  locateSession("s-open", "Group admins (dock open)", CWD, { status: "streaming", processes: PROCESSES }),
  locateSession("s-phone", "Group admins (phone)", CWD, { status: "streaming", processes: PROCESSES }),
];
const byId = (id: string) => SESSIONS.find((s) => s.id === id);

// -- Lanes (shared by every pane) ---------------------------------------------------------------------

const ICON = (path: string) => <Icon path={path} size={0.7} />;

const changesLane: DockLane = {
  key: "changes",
  label: "Changes",
  icon: ICON(mdiFileDocumentEditOutline),
  title: "98 files changed",
  meta: <span className="tabular-nums text-[var(--text-secondary)]">+903 −88</span>,
  summary: "98 files changed +903 −88",
  summaryText: "98 files changed +903 −88",
  expandable: false,
};
const openspecLane: DockLane = {
  key: "openspec",
  label: "OpenSpec",
  icon: ICON(mdiCheckboxMarkedOutline),
  title: "group-admins-and-admin-plugin",
  meta: <span className="tabular-nums text-[var(--text-secondary)]">12/39 tasks</span>,
  summary: "group-admins-and-admin-plugin 12/39 tasks",
  summaryText: "group-admins-and-admin-plugin 12/39 tasks",
  expandable: false,
};
const contextLane: DockLane = {
  key: "context",
  label: "Context",
  icon: ICON(mdiViewDashboardOutline),
  title: "",
  summary: "plugin context",
  summaryText: "plugin context",
  expandable: false,
};

/** Variant A: the declared server as a dock lane. Open = the same probe the chip runs today. */
function previewLane(ring?: (n: ReactNode) => ReactNode): DockLane {
  const open = <OpenButton />;
  return {
    key: "queue" as DockLaneKey,
    label: "Preview",
    icon: ICON(mdiServerNetwork),
    title: <span className="truncate">{CHIP.title}</span>,
    meta: <span className="font-mono text-[var(--text-tertiary)]">{HOST}</span>,
    summary: "1 preview server",
    summaryText: "1 preview server",
    expandable: false,
    actions: ring ? ring(open) : open,
  };
}

// -- Proposed chips (mock-local) ----------------------------------------------------------------------

function OpenButton() {
  return (
    <button
      type="button"
      aria-label={`Open ${CHIP.title} (${HOST})`}
      className="inline-flex min-h-6 items-center gap-1 rounded px-2 text-xs font-medium text-[var(--accent-blue)] hover:bg-[var(--bg-hover)] max-md:min-h-11"
    >
      Open <Icon path={mdiOpenInNew} size={0.5} />
    </button>
  );
}

/** Compact inline pill (variants B, C): icon + label, host in the tooltip / accessible name. */
function PreviewPill({ showHost = false }: { showHost?: boolean }) {
  return (
    <button
      type="button"
      title={`${CHIP.title} — ${HOST}. Tap to probe 127.0.0.1 and open a restricted preview`}
      aria-label={`${CHIP.title} — ${HOST}. Tap to probe 127.0.0.1 and open a restricted preview`}
      className="inline-flex h-6 min-w-0 max-w-[28ch] items-center gap-1.5 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-primary)] px-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] max-md:h-9"
    >
      <Icon path={mdiServerNetwork} size={0.55} className="shrink-0 text-[var(--accent-blue)]" />
      <span className="min-w-0 truncate font-medium text-[var(--text-primary)]">{CHIP.title}</span>
      {showHost && <span className="shrink-0 font-mono text-[var(--text-tertiary)]">:{CHIP.port}</span>}
    </button>
  );
}

/** Variant E: same slot, but a 24px tab joined to the dock's top edge (shares its surface). */
function PreviewTab() {
  return (
    <button
      type="button"
      aria-label={`${CHIP.title} — ${HOST}. Tap to probe 127.0.0.1 and open a restricted preview`}
      className="relative top-px ml-3 inline-flex h-6 min-w-0 max-w-full items-center gap-1.5 rounded-t-md border border-b-0 border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-2.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
    >
      <Icon path={mdiServerNetwork} size={0.55} className="shrink-0 text-[var(--accent-blue)]" />
      <span className="min-w-0 truncate font-medium text-[var(--text-primary)]">{CHIP.title}</span>
      <span className="shrink-0 font-mono text-[var(--text-tertiary)]">{HOST}</span>
    </button>
  );
}

// -- Collapsed-dock replica (phone fixes) --------------------------------------------------------------
// Same classes as ComposerDock's collapsed root + SummaryBar (ComposerDock.tsx), so only the segment
// order / truncation differs from the real bar.

type Seg = { key: string; text: string; preview?: boolean };
const SEGS: Seg[] = [
  { key: "processes", text: "4 background processes" },
  { key: "changes", text: "98 files changed +903 −88" },
  { key: "openspec", text: "group-admins-and-admin-plugin 12/39 tasks" },
  { key: "preview", text: "1 preview server", preview: true },
  { key: "context", text: "plugin context" },
];
const Dot = () => (
  <span aria-hidden="true" className="px-1.5 text-[var(--text-secondary)]">
    {"\u00b7"}
  </span>
);
function Segment({ seg }: { seg: Seg }) {
  return (
    <>
      {seg.key === "processes" && (
        <span aria-hidden="true" className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[var(--status-working)]" />
      )}
      {seg.preview && <Icon path={mdiServerNetwork} size={0.5} className="mr-1 inline-block align-[-2px] text-[var(--accent-blue)]" />}
      <span className="tabular-nums">{seg.text}</span>
    </>
  );
}
function DockShell({ children, surfaced }: { children: ReactNode; surfaced?: ReactNode }) {
  return (
    <div className="relative z-0 mx-5 -mb-6 flex min-h-0 shrink flex-col rounded-t-xl border border-b-0 border-[var(--border-secondary)] bg-[var(--bg-secondary)] pb-6 shadow-[inset_0_1px_0_var(--elevation-rim)]">
      {surfaced && <div className="flex flex-none flex-col">{surfaced}</div>}
      <div style={{ height: COLLAPSED_BAR_PX }} className={`flex flex-none items-stretch ${surfaced ? "border-t border-[var(--border-subtle)]" : ""}`}>
        <button type="button" className="flex min-w-0 flex-1 items-center px-3 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)]">
          {children}
        </button>
      </div>
    </div>
  );
}
/** Fix 1: Preview lane first in DOCK_LANE_ORDER; the rest truncates after it. */
function BarPreviewFirst({ ring }: { ring: (n: ReactNode) => ReactNode }) {
  const order = [SEGS[3], ...SEGS.filter((x) => !x.preview)];
  return (
    <DockShell>
      <span className="min-w-0 flex-1 truncate whitespace-nowrap">
        {order.map((seg, i) => (
          <span key={seg.key}>
            {i > 0 && <Dot />}
            {seg.preview ? ring(<span><Segment seg={seg} /></span>) : <Segment seg={seg} />}
          </span>
        ))}
      </span>
    </DockShell>
  );
}
/** Fix 2: order unchanged; Preview segment is flex-none at the bar's end, the others truncate before it. */
function BarPreviewPinned({ ring = (n) => n, surfaced }: { ring?: (n: ReactNode) => ReactNode; surfaced?: ReactNode }) {
  const rest = SEGS.filter((x) => !x.preview);
  return (
    <DockShell surfaced={surfaced}>
      <span className="min-w-0 flex-1 truncate whitespace-nowrap">
        {rest.map((seg, i) => (
          <span key={seg.key}>
            {i > 0 && <Dot />}
            <Segment seg={seg} />
          </span>
        ))}
      </span>
      <span className="flex-none whitespace-nowrap">
        <Dot />
        {ring(<span><Segment seg={SEGS[3]} /></span>)}
      </span>
    </DockShell>
  );
}

// -- Dock lane surfacing (new): a lane pops ONLY its own row above the collapsed bar ------------------
// Same row classes as ComposerDock's LaneRow (non-expandable header). In flow inside the dock root:
// the dock grows upward, the transcript gives up the height, nothing is covered. Newest on top,
// at most 2 rows + "+N more". Close is remembered per surface key. TTL text is static here.

const LANE_ICON = "flex h-4 w-4 flex-none items-center justify-center text-[var(--text-secondary)] [&>svg]:h-4 [&>svg]:w-4";

function CloseButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      aria-label={`Dismiss ${label}`}
      className="inline-flex min-h-6 min-w-6 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] max-md:min-h-11 max-md:min-w-11"
    >
      <Icon path={mdiClose} size={0.6} />
    </button>
  );
}

function SurfacedRow({ icon, title, meta, action, ttl }: { icon: string; title: string; meta?: string; action: ReactNode; ttl?: string }) {
  return (
    <div role="group" aria-label={title} className="border-t border-[var(--border-subtle)] first:border-t-0">
      <div className="relative flex min-h-10 flex-none items-center gap-1.5 pl-3 pr-2 text-xs max-md:min-h-11">
        <div className="flex min-h-10 min-w-0 flex-1 items-center gap-2 max-md:min-h-11">
          <span aria-hidden="true" className={LANE_ICON}>
            <Icon path={icon} size={0.7} />
          </span>
          <span className="min-w-0 shrink-[0.5] truncate font-semibold">{title}</span>
          {meta && <span className="min-w-0 flex-1 truncate font-mono text-[var(--text-tertiary)]">{meta}</span>}
        </div>
        <div className="flex flex-none items-center gap-1">
          {ttl && <span className="tabular-nums text-[var(--text-tertiary)]">{ttl}</span>}
          {action}
          <CloseButton label={title} />
        </div>
      </div>
    </div>
  );
}

const ViewButton = () => (
  <button type="button" className="inline-flex min-h-6 items-center rounded px-2 text-xs font-medium text-[var(--accent-blue)] hover:bg-[var(--bg-hover)] max-md:min-h-11">
    View
  </button>
);

const previewRow = (ttl?: string) => (
  <SurfacedRow icon={mdiServerNetwork} title={CHIP.title} meta={HOST} action={<OpenButton />} ttl={ttl} />
);
const subagentRow = <SurfacedRow icon={mdiRobotOutline} title="Subagent review finished" meta="3 findings" action={<ViewButton />} />;
const moreRow = (
  <div className="border-t border-[var(--border-subtle)] px-3 py-1 text-xs text-[var(--text-secondary)]">
    <button type="button" className="min-h-6 rounded px-1 hover:bg-[var(--bg-hover)] max-md:min-h-11">+1 more</button>
  </div>
);

/** Q3 option 1: a plugin surface on an EXPANDED dock, in flow, joined to the dock's top edge. */
const expandedSurfaceTop = (
  <div className="-mb-px rounded-t-xl border border-b-0 border-[var(--border-secondary)] bg-[var(--bg-secondary)]">{subagentRow}</div>
);

// -- Chat column (production stack order: transcript, chip slot `mx-5`, dock, composer) -----------------

function Tail() {
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-end gap-3 overflow-y-auto p-4 text-sm">
      <div className="max-w-[85%] text-[var(--text-primary)]">
        Should I go with option 1 for invites, or check Keycloak's organization invites first? After that I'll write the
        spec for all six items.
      </div>
    </div>
  );
}

interface ColumnProps {
  sessionId: string;
  /** Content of the chip slot (`composer-stack-anchor`), today `canvas-chip-tray`. */
  slot?: ReactNode;
  /** Variant A adds the preview lane. */
  extraLane?: DockLane;
  /** Absolutely placed over the dock (variant B) — the bar row is internal to `SummaryBar`. */
  overDock?: ReactNode;
  /** Replaces the real dock (phone fixes: the bar row is internal to SummaryBar, so it is replicated). */
  dock?: ReactNode;
  /** Rendered through CommandInput's real `toolbarExtra` prop (variant C). */
  toolbarExtra?: ReactNode;
}

function ChatColumn({ sessionId, slot, extraLane, overDock, toolbarExtra, dock }: ColumnProps) {
  const session = byId(sessionId);
  const lanes = [changesLane, openspecLane, ...(extraLane ? [extraLane] : []), contextLane];
  return (
    <UiPrimitiveProvider value={primitives}>
      <SplitWorkspaceProvider sessionId={sessionId} cwd={CWD}>
        <div className="relative flex h-full min-h-0 flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]">
          <Tail />
          {slot != null && <div className="mx-5 shrink-0">{slot}</div>}
          <div className="relative">
            {dock ?? <ComposerDock session={session} cwd={CWD} openLane={null} onOpenLaneChange={noop} lanes={lanes} />}
            {overDock}
          </div>
          <CommandInput commands={[]} onSend={noop} sessionStatus="streaming" onAbort={noop} sessionId={sessionId} currentCwd={CWD} model="cc/claude-opus-5-5" toolbarExtra={toolbarExtra} />
        </div>
      </SplitWorkspaceProvider>
    </UiPrimitiveProvider>
  );
}

/** Today: the real chip in the real tray classes (`flex flex-col items-start gap-2 pb-3`). */
const todayTray = (ring = true) => {
  const chip = <CanvasServerChip chip={CHIP} />;
  return (
    <div data-testid="canvas-chip-tray" className="flex flex-col items-start gap-2 pb-3 max-md:pb-6">
      {ring ? <Issue n={1} tip="Own row: 56px for one fact">{chip}</Issue> : chip}
    </div>
  );
};

const H = "h-[640px]";
const current = (id = "s-main") => (
  <div className={H}>
    <ChatColumn sessionId={id} slot={todayTray()} />
  </div>
);

// -- Mock ---------------------------------------------------------------------------------------------

const locatePart = <ChatColumn sessionId="s-main" slot={todayTray(false)} />;
const phonePart = <ChatColumn sessionId="s-phone" slot={todayTray(false)} />;

const mock: Mock = {
  title: "Canvas server chip - placement variants",
  category: "Chat",
  change: "move-canvas-server-chip-to-dock-lane",
  locate: {
    page: <DashboardPage sessions={SESSIONS} part={locatePart} />,
    script: [
      { say: "Open the session", target: sessionTarget("s-main"), act: "click", expect: "canvas-server-chip" },
      { say: "the server chip above the dock", target: "canvas-server-chip", act: "spot" },
    ],
    phone: {
      page: <DashboardPage phone sessions={SESSIONS} part={phonePart} />,
      script: [
        { say: "Open the session", target: sessionTarget("s-phone"), act: "click", expect: "canvas-server-chip" },
        { say: "the server chip above the dock", target: "canvas-server-chip", act: "spot" },
      ],
    },
  },
  frames: [
    {
      title: "A - Preview lane (dock collapsed)",
      width: 1000,
      why: "Server becomes session context: one segment in the summary bar, no own row. Open needs the dock expanded.",
      current: current(),
      proposed: (
        <div className={H}>
          <ChatColumn sessionId="s-main" extraLane={previewLane()} />
        </div>
      ),
    },
    {
      title: "A - Preview lane (dock expanded)",
      width: 1000,
      why: "Expanded, the lane lists each declared server with an Open action; two servers = two rows, not two chips.",
      current: (
        <div className={H}>
          <ChatColumn sessionId="s-open" slot={todayTray()} />
        </div>
      ),
      proposed: (
        <div className={H}>
          <ChatColumn
            sessionId="s-open"
            extraLane={previewLane((n) => (
              <Fix n={1} tip="Preview lane row, Open = probe">
                {n}
              </Fix>
            ))}
          />
        </div>
      ),
    },
    {
      title: "B - Trailing action on the dock bar",
      width: 1000,
      why: "One tap from the collapsed bar, like Pin. No own row; weak with 2+ servers (first + count).",
      current: current(),
      proposed: (
        <div className={H}>
          <ChatColumn
            sessionId="s-main"
            overDock={
              // The bar row is internal to SummaryBar: overlay its right end. The dock's -mb-6 makes the
              // wrapper end at the bar's bottom edge, so bottom:0 lines up with the bar row.
              <div className="absolute z-[1] flex items-center" style={{ right: 28, bottom: 0, height: COLLAPSED_BAR_PX }}>
                <Fix n={1} tip="Pill at the bar's right end">
                  <PreviewPill />
                </Fix>
              </div>
            }
          />
        </div>
      ),
    },
    {
      title: "C - Composer toolbar",
      width: 1000,
      why: "Real toolbarExtra slot (after Steer, before the spacer); always present while a composer is live.",
      current: current(),
      proposed: (
        <div className={H}>
          <ChatColumn
            sessionId="s-main"
            toolbarExtra={
              <Fix n={1} tip="Pill via toolbarExtra, after Steer">
                <PreviewPill showHost />
              </Fix>
            }
          />
        </div>
      ),
    },
    {
      title: "E - Slim tab on the dock edge",
      width: 1000,
      why: "Smallest change: same slot, 24px tab joined to the dock surface instead of a floating 44px pill.",
      current: current(),
      proposed: (
        <div className={H}>
          <ChatColumn
            sessionId="s-main"
            slot={
              <Fix n={1} tip="24px tab, dock surface">
                <PreviewTab />
              </Fix>
            }
          />
        </div>
      ),
    },
    {
      title: "Phone - today vs A (lane)",
      phone: true,
      why: "375px: the pill row is gone, but the real bar truncates after '98 files…', so '1 preview server' is cut off.",
      current: (
        <div className="h-[700px]">
          <ChatColumn sessionId="s-phone" slot={todayTray()} />
        </div>
      ),
      proposed: (
        <div className="h-[700px]">
          <ChatColumn
            sessionId="s-phone"
            extraLane={previewLane()}
            overDock={
              <div className="pointer-events-none absolute z-[1]" style={{ right: 20, bottom: 0, height: COLLAPSED_BAR_PX, width: 64 }}>
                <Issue n={2} tip="Preview segment truncated away" block>
                  <div style={{ height: COLLAPSED_BAR_PX }} />
                </Issue>
              </div>
            }
          />
        </div>
      ),
    },
    {
      title: "Phone fix 1 - Preview lane first",
      phone: true,
      why: "Preview leads the bar (lane order: preview before processes); the other segments truncate after it.",
      current: (
        <div className="h-[700px]">
          <ChatColumn sessionId="s-phone" extraLane={previewLane()} />
        </div>
      ),
      proposed: (
        <div className="h-[700px]">
          <ChatColumn
            sessionId="s-phone"
            dock={<BarPreviewFirst ring={(n) => <Fix n={3} tip="Preview first, always visible">{n}</Fix>} />}
          />
        </div>
      ),
    },
    {
      title: "Phone fix 2 - Preview pinned at the end",
      phone: true,
      why: "Lane order unchanged; the Preview segment never shrinks, the other segments truncate before it.",
      current: (
        <div className="h-[700px]">
          <ChatColumn sessionId="s-phone" extraLane={previewLane()} />
        </div>
      ),
      proposed: (
        <div className="h-[700px]">
          <ChatColumn
            sessionId="s-phone"
            dock={<BarPreviewPinned ring={(n) => <Fix n={4} tip="Preview pinned, others truncate">{n}</Fix>} />}
          />
        </div>
      ),
    },
    {
      title: "Surfacing - server declared",
      width: 1000,
      why: "On declare the Preview lane surfaces only its own row above the bar: Open is one tap, x closes it.",
      current: (
        <div className={H}>
          <ChatColumn sessionId="s-main" extraLane={previewLane()} />
        </div>
      ),
      proposed: (
        <div className={H}>
          <ChatColumn
            sessionId="s-main"
            dock={<BarPreviewPinned surfaced={<Fix n={1} tip="Surfaced lane row, in flow" block>{previewRow()}</Fix>} />}
          />
        </div>
      ),
    },
    {
      title: "Surfacing - stacked by arrival",
      width: 1000,
      why: "Newest on top, at most 2 rows; a third request folds into +1 more. Each row closes on its own.",
      proposed: (
        <div className={H}>
          <ChatColumn
            sessionId="s-main"
            dock={
              <BarPreviewPinned
                surfaced={
                  <Fix n={1} tip="2 rows max, then +N more" block>
                    <div>
                      {subagentRow}
                      {previewRow()}
                      {moreRow}
                    </div>
                  </Fix>
                }
              />
            }
          />
        </div>
      ),
    },
    {
      title: "Surfacing - TTL fold-back",
      width: 1000,
      why: "A plugin may pass ttlMs (host-clamped, paused on hover/focus). On expiry the row folds back to its bar segment.",
      steps: [
        {
          label: "surfaced, ttl 15s",
          proposed: (
            <div className={H}>
              <ChatColumn
                sessionId="s-main"
                dock={<BarPreviewPinned surfaced={<Fix n={1} tip="Remaining time, static text" block>{previewRow("12s")}</Fix>} />}
              />
            </div>
          ),
        },
        {
          label: "expired: segment only",
          proposed: (
            <div className={H}>
              <ChatColumn sessionId="s-main" dock={<BarPreviewPinned ring={(n) => <Fix n={2} tip="Folded back into the bar">{n}</Fix>} />} />
            </div>
          ),
        },
      ],
    },
    {
      title: "Surfacing - phone",
      phone: true,
      why: "375px: the surfaced row is full width (never truncated); close and Open are 44px targets.",
      current: (
        <div className="h-[700px]">
          <ChatColumn sessionId="s-phone" slot={todayTray()} />
        </div>
      ),
      proposed: (
        <div className="h-[700px]">
          <ChatColumn
            sessionId="s-phone"
            dock={<BarPreviewPinned surfaced={<Fix n={1} tip="Full-width row, 44px targets" block>{previewRow()}</Fix>} />}
          />
        </div>
      ),
    },
    {
      title: "Q3 - plugin surface while the dock is expanded",
      width: 1000,
      why: "Option 1: plugin rows also show on an expanded dock. Option 2: an expanded dock hides them. '+N more' reveals inline.",
      steps: [
        {
          label: "option 1: expanded dock, plugin row on top",
          proposed: (
            <div className={H}>
              <ChatColumn sessionId="s-open" slot={<Fix n={1} tip="Plugin row stays visible" block>{expandedSurfaceTop}</Fix>} />
            </div>
          ),
        },
        {
          label: "option 2: expanded dock, plugin row hidden",
          proposed: (
            <div className={H}>
              <ChatColumn sessionId="s-open" />
            </div>
          ),
        },
        {
          label: "both: '+1 more' revealed inline (collapsed)",
          proposed: (
            <div className={H}>
              <ChatColumn
                sessionId="s-main"
                dock={
                  <BarPreviewPinned
                    surfaced={
                      <Fix n={2} tip="All 3 rows, no expand" block>
                        <div>
                          <SurfacedRow icon={mdiCheckboxMarkedOutline} title="Task 4.2 done" meta="12/39" action={<ViewButton />} />
                          {subagentRow}
                          {previewRow()}
                        </div>
                      </Fix>
                    }
                  />
                }
              />
            </div>
          ),
        },
      ],
    },
  ],
};
export default mock;
