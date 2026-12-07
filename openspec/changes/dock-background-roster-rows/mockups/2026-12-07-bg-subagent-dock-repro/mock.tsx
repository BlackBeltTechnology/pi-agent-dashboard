// Composer dock background subagent rows in Robert's roster grammar (add-designed-subagent-cards).
// Current = the REAL `BackgroundSubagentDockGroup` (BackgroundAgentRow). Proposed = the REAL `RosterRow`
// (the row the AgentControl / subagents:run / subagents:mail chat cards use since #1259), mounted as a
// mock-only `composer-dock-process-group` claim inside the REAL `ComposerDock`. Dock-only additions on
// top of RosterRow (elapsed + Stop) are ringed: RosterRow has neither today.
// Data: the REAL plugin reducer folds pi-dashboard-subagents 0.10.0-shaped frames; asking / queue /
// stoppable / bg-id fields are patched onto the folded rows (they arrive via registry snapshots live).
// Frames 3-5 keep the render-vs-data bisect for the "rows gone from the dock" bug.

import { ComposerDock } from "@app/components/chat/ComposerDock.tsx";
import type { DockLaneKey } from "@app/components/chat/composer-dock-model.ts";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives";
import { UiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime";
import { createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { DOCK_STOP_BUTTON_CLASS, viewOfSubagent } from "@subagents/client/BackgroundAgentRow.tsx";
import { RosterRow, type RosterState, type RosterView } from "@subagents/client/RosterRow.tsx";
import { sessionEventReducer } from "@subagents/client/sessionEventReducer.ts";
import { BackgroundSubagentDockGroup, SubagentDockGroup } from "@subagents/client/SubagentDockGroup.tsx";
import { Fix, Issue, type Mock } from "mock-site/kit";
import { type ComponentType, type ReactNode, useEffect, useState } from "react";

const SID = "mock-session";
const NOW = Date.now();

type Ev = { eventType: string; data: Record<string, unknown> };
type St = { messages: unknown[]; pluginState: Map<string, unknown> };
type Sub = Record<string, unknown>;

// ---------------------------------------------------------------------------------------------
// Data: real reducer over producer-shaped frames
// ---------------------------------------------------------------------------------------------

const spawn = (id: string, type: string, task: string, status: string, withFlag = true): Ev[] => {
  const details = (s: string) => ({ ...(withFlag ? { background: true } : {}), subagentType: type, description: task, status: s });
  const evs: Ev[] = [{ eventType: "subagent_created", data: { id, agentId: id, type, description: task, details: details("queued") } }];
  if (status !== "queued") evs.push({ eventType: "subagent_started", data: { id, agentId: id, type, description: task, details: details("running") } });
  return evs;
};

function fold(trace: Ev[]): Map<string, Sub> {
  let s: St = { messages: [], pluginState: new Map() };
  trace.forEach((ev, i) => {
    // biome-ignore lint/suspicious/noExplicitAny: mock harness over the plugin's structural state types
    s = sessionEventReducer.reduce(s as any, { ...ev, timestamp: NOW - (trace.length - i) * 30_000 } as any) as St;
  });
  return (s.pluginState.get("subagents") as Map<string, Sub> | undefined) ?? new Map();
}

/** Patch fields that live sessions get from registry snapshots / stop capability. */
function patch(map: Map<string, Sub>, id: string, extra: Sub): void {
  const cur = map.get(id);
  if (cur) map.set(id, { ...cur, ...extra });
}

/** Three live background agents: one asking, one running, one queued. */
function rosterState(): Map<string, Sub> {
  const map = fold([
    ...spawn("a1", "code-reviewer", "Review the dock diff for regressions", "running"),
    ...spawn("a2", "docs-writer", "Write the dock section of docs/composer-dock.md", "running"),
    ...spawn("a3", "Explore", "Map every composer-dock-process-group claim", "queued"),
    { eventType: "subagent_delta", data: { agentId: "a1", blockId: 0, offset: 0, kind: "text", text: "Reading ComposerDock.tsx and ProcessesLane.tsx; LaneRow flex change looks safe…" } },
  ]);
  patch(map, "a1", { backgroundId: "bg-3f9a21", stoppable: true, startedAt: NOW - 3 * 60_000 - 56_000 });
  patch(map, "a2", {
    backgroundId: "bg-c07e5d",
    stoppable: true,
    startedAt: NOW - 72_000,
    asking: { questionId: "q-2", question: "Should the dock section also cover the compact (phone) sheet, or only the desktop lane?" },
  });
  patch(map, "a3", { backgroundId: "bg-81d2aa", stoppable: true, queuePosition: 1 });
  return map;
}

/** Decision 1 stress case: 2 asking agents with long questions + 2 running, in the 200px lane. */
function tallState(): Map<string, Sub> {
  const map = fold([
    ...spawn("t1", "docs-writer", "Write the dock section of docs/composer-dock.md", "running"),
    ...spawn("t2", "security-auditor", "Audit the payload route owner gate", "running"),
    ...spawn("t3", "code-reviewer", "Review the dock diff for regressions", "running"),
    ...spawn("t4", "Explore", "Map every composer-dock-process-group claim", "running"),
  ]);
  patch(map, "t1", {
    backgroundId: "bg-c07e5d", stoppable: true, startedAt: NOW - 72_000,
    asking: { questionId: "q-2", question: "Should the dock section also cover the compact (phone) sheet, or only the desktop lane? The compact sheet reuses the lane body but has its own height rules, chip row and focus handling, and documenting both doubles the section. If both, should the phone screenshots come from the 375px or the 390px viewport?" },
  });
  patch(map, "t2", {
    backgroundId: "bg-77aa01", stoppable: true, startedAt: NOW - 150_000,
    asking: { questionId: "q-5", question: "The entry payload route has no owner gate today. Do you want the fix in this change, or a separate security change with its own review? A separate change keeps this one plugin-only, but leaves the route open until it ships." },
  });
  patch(map, "t3", { backgroundId: "bg-3f9a21", stoppable: true, startedAt: NOW - 236_000 });
  patch(map, "t4", { backgroundId: "bg-81d2aa", stoppable: true, startedAt: NOW - 41_000 });
  return map;
}

// ---------------------------------------------------------------------------------------------
// Proposed: roster rows in the dock
// ---------------------------------------------------------------------------------------------

const LIVE: Record<string, RosterState> = { queued: "queued", running: "running", asking: "asking" };
const elapsed = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
};

/** Dock row → RosterView, the same mapping the AgentControl card applies to live rows. */
function dockView(sub: Sub): RosterView & { startedAt?: number } {
  // biome-ignore lint/suspicious/noExplicitAny: plugin state is structural
  const v = viewOfSubagent(sub as any);
  const p = sub as { backgroundId?: string; type?: string; asking?: { questionId?: string; question?: string } };
  const state = LIVE[v.state] ?? "running";
  return {
    key: String(sub.id),
    bgId: p.backgroundId,
    title: v.title,
    type: p.type,
    task: v.task,
    state,
    // Queued keeps its queue position in the task line (design D2); running shows the live line.
    activity: state === "running" ? v.latest : state === "queued" ? (v.queuePos ? `#${v.queuePos} in queue` : "pending") : undefined,
    question: state === "asking" ? { text: p.asking?.question, id: p.asking?.questionId } : undefined,
    openAgentId: state === "queued" ? undefined : String(sub.id),
    startedAt: state === "queued" ? undefined : v.startedAt,
  };
}

/** Elapsed + Stop: the dock's own controls, kept beside the roster row. */
function DockControls({ view, ring }: { view: ReturnType<typeof dockView>; ring?: boolean }) {
  const [now, setNow] = useState(NOW);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const body = (
    <div className="ml-auto flex shrink-0 items-center gap-1 pr-1.5">
      {view.startedAt !== undefined && <span className="text-[11px] tabular-nums text-[var(--text-tertiary)]">{elapsed(now - view.startedAt)}</span>}
      <button
        type="button"
        className={DOCK_STOP_BUTTON_CLASS}
        aria-label={view.state === "queued" ? `Remove subagent ${view.title} from queue` : `Stop subagent ${view.title}`}
      >
        Stop
      </button>
    </div>
  );
  return ring ? (
    <div className="ml-auto">
      <Fix n={3} tip="Dock keeps elapsed + Stop">
        {body}
      </Fix>
    </div>
  ) : (
    body
  );
}

/** Dock action target floor (dashboard-shell-slots): mirrors ComposerDockRow's ACTION_TARGETS (design D7). */
const TARGETS =
  "[&_button]:min-h-6 [&_button]:min-w-6 max-md:[&_button]:min-h-11 max-md:[&_button]:min-w-11 [&_a]:min-h-6 [&_a]:min-w-6 max-md:[&_a]:min-h-11 max-md:[&_a]:min-w-11 [&_button]:inline-flex [&_button]:items-center [&_button]:justify-center [&_a]:inline-flex [&_a]:items-center [&_a]:justify-center";

/** Kit block rings are `display: grid` (auto column): keeps ringed content at the lane width. */
// `overflow-clip`, not `hidden`: hidden makes a scroll container and breaks the asking block's `sticky top-0`.
const Fit = ({ children }: { children: ReactNode }) => <div className="w-full min-w-0 overflow-clip">{children}</div>;

/**
 * Asking row: full roster row, controls under the callout. Phone: not pinned (see ProposedRows), question
 * clamped to 2 lines with a "Show full question" toggle (the full-screen view does not show the question).
 */
/** Decision 1 options for the wide-screen asking row: none (approved), clamp 3 lines, or cap the pinned block. */
type AskHeight = "none" | "clamp3" | "cap";

function AskingRow({ view, narrow, height = "none" }: { view: ReturnType<typeof dockView>; narrow?: boolean; height?: AskHeight }) {
  const [full, setFull] = useState(false);
  const clamps = narrow || height === "clamp3";
  const clamp = !clamps || full ? "" : narrow ? "[&_[data-testid=roster-question-text]]:line-clamp-2" : "[&_[data-testid=roster-question-text]]:line-clamp-3";
  return (
    // Controls under the callout, right-aligned: beside the full row they starve the title on a phone.
    <div className={`min-w-0 ${TARGETS} ${clamp}`}>
      <RosterRow sessionId={SID} view={view} />
      <div className="-mt-1 flex items-center justify-end gap-1 pb-1">
        {clamps && (
          <button
            type="button"
            aria-expanded={full}
            onClick={() => setFull((f) => !f)}
            className="focus-ring rounded px-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            {full ? "Show less" : "Show full question"}
          </button>
        )}
        <DockControls view={view} />
      </div>
    </div>
  );
}

function ProposedRows({ map, rings, narrow, height = "none" }: { map: Map<string, Sub>; rings: boolean; narrow?: boolean; height?: AskHeight }) {
  const seen = new Set<string>();
  const views = [...map.values()]
    .filter((s) => (s.status === "created" || s.status === "running") && s.background === true && !seen.has(String(s.id)) && seen.add(String(s.id)))
    .map(dockView)
    // Phone: drop the mono `bg-` id so the title is never truncated to "docs…" (Open still resolves by agent id).
    .map((v) => (narrow ? { ...v, bgId: undefined } : v));
  const asking = views.filter((v) => v.state === "asking");
  const rest = views.filter((v) => v.state !== "asking");
  const askingBlock = (
    // Phone: the full asking row would fill the 200px lane cap and, pinned, hide every other row.
    // So on a phone it is not pinned; its question clamps to 2 lines with a "Show full question" toggle.
    // Decision 1 option "cap": the pinned block stops at 120px and scrolls inside, so running rows stay visible.
    <div
      className={
        narrow
          ? ""
          : `sticky top-0 z-[1] bg-[var(--bg-secondary)] ${height === "cap" ? "max-h-[120px] overflow-y-auto border-b border-[var(--border-subtle)]" : ""}`
      }
    >
      {asking.map((v) => (
        <AskingRow key={v.key} view={v} narrow={narrow} height={height} />
      ))}
    </div>
  );
  const compactBlock = (
    <div>
      {rest.map((v, i) => (
        // Wraps: the compact row's title / id / pill never shrink, so on a narrow lane elapsed + Stop
        // drop to their own right-aligned line instead of overlapping the pill.
        <div key={v.key} className={`flex min-w-0 flex-wrap items-center ${TARGETS}`}>
          <div className="min-w-0 flex-[1_1_18rem] overflow-hidden">
            <RosterRow sessionId={SID} view={v} compact />
          </div>
          <DockControls view={v} ring={rings && i === 0} />
        </div>
      ))}
    </div>
  );
  return (
    <>
      {rings ? (
        <Fix n={1} tip="Asking: full row + callout, pinned" block>
          <Fit>{askingBlock}</Fit>
        </Fix>
      ) : (
        askingBlock
      )}
      {rings ? (
        <Fix n={2} tip="Running/queued: compact roster rows" block>
          <Fit>{compactBlock}</Fit>
        </Fix>
      ) : (
        compactBlock
      )}
    </>
  );
}

/** Mock-only claim: summary reports the same count/noun as today; rows render roster rows. */
function makeProposedClaim(map: Map<string, Sub>, narrow?: boolean, height?: AskHeight): ComponentType<{ mode: "summary" | "rows"; reportSummary: (s: { count: number; noun: string } | null) => void }> {
  return function ProposedBackgroundGroup({ mode, reportSummary }) {
    const count = [...map.values()].filter((s) => s.background === true && (s.status === "created" || s.status === "running")).length;
    useEffect(() => {
      if (mode === "summary") reportSummary(count ? { count, noun: count === 1 ? "background subagent" : "background subagents" } : null);
    }, [mode, count, reportSummary]);
    if (mode === "summary") return null;
    return <ProposedRows map={map} rings={height === undefined} narrow={narrow} height={height} />;
  };
}

// ---------------------------------------------------------------------------------------------
// Host
// ---------------------------------------------------------------------------------------------

const primitives = createHostPrimitiveRegistry();
const session = { id: SID, cwd: "/tmp/repro", status: "streaming", processes: [] } as never;

function Host({ state, registry, children }: { state: unknown; registry: ReturnType<typeof createSlotRegistry>; children: ReactNode }) {
  return (
    <UiPrimitiveProvider value={primitives}>
      <PluginContextProvider registry={registry} useSessionPluginState={(pid, sid) => (pid === "subagents" && sid === SID ? state : undefined)}>
        {children}
      </PluginContextProvider>
    </UiPrimitiveProvider>
  );
}

/** The dock drops an open lane that is still empty on first render (claims report their summary in an
 * effect), so open Processes once the summary has landed. */
function useOpenProcesses() {
  const [open, setOpen] = useState<DockLaneKey | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setOpen("processes"), 80);
    return () => clearTimeout(t);
  }, []);
  return [open, setOpen] as const;
}

function Dock({ variant, phone, height, tall }: { variant: "current" | "proposed"; phone?: boolean; height?: AskHeight; tall?: boolean }) {
  const [open, setOpen] = useOpenProcesses();
  const [state] = useState(tall ? tallState : rosterState);
  const [registry] = useState(() => {
    const r = createSlotRegistry();
    r.addClaim({ pluginId: "subagents", priority: 100, slot: "composer-dock-process-group", Component: SubagentDockGroup } as never);
    r.addClaim({
      pluginId: "subagents",
      priority: 100,
      slot: "composer-dock-process-group",
      Component: variant === "current" ? BackgroundSubagentDockGroup : makeProposedClaim(state, phone, height),
    } as never);
    return r;
  });
  const dock = <ComposerDock session={session} cwd="/tmp/repro" openLane={open} onOpenLaneChange={setOpen} />;
  return (
    <Host state={state} registry={registry}>
      <div className={`flex flex-col justify-end bg-[var(--bg-primary)] p-3 ${phone ? "min-h-[520px]" : "min-h-[440px]"}`}>
        {variant === "current" ? (
          <Issue n={1} tip="Thin rows; chat cards differ" block>
            {dock}
          </Issue>
        ) : (
          dock
        )}
      </div>
    </Host>
  );
}

// ---------------------------------------------------------------------------------------------
// Diagnostic frames (render vs data bisect)
// ---------------------------------------------------------------------------------------------

const claimProps = (mode: "rows" | "summary") => ({ session, mode, reportSummary: () => {} }) as never;

function ClaimsOnly({ withFlag }: { withFlag: boolean }) {
  const state = fold(spawn("a1", "probe", "Background probe for dock repro", "running", withFlag));
  const sub = state.get("a1");
  return (
    <Host state={state} registry={createSlotRegistry()}>
      <div className="grid gap-3 p-3 text-xs text-[var(--text-secondary)]">
        <div>
          reduced row: status=<b>{String(sub?.status)}</b> background=<b>{String(sub?.background)}</b>
        </div>
        <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1.5">
          <div className="px-1.5 pb-1 font-semibold">BackgroundSubagentDockGroup (rows)</div>
          <BackgroundSubagentDockGroup {...claimProps("rows")} />
        </div>
        <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-1.5">
          <div className="px-1.5 pb-1 font-semibold">SubagentDockGroup (foreground, rows)</div>
          <SubagentDockGroup {...claimProps("rows")} />
        </div>
      </div>
    </Host>
  );
}

function RealDockOne() {
  const [open, setOpen] = useOpenProcesses();
  const [registry] = useState(() => {
    const r = createSlotRegistry();
    r.addClaim({ pluginId: "subagents", priority: 100, slot: "composer-dock-process-group", Component: SubagentDockGroup } as never);
    r.addClaim({ pluginId: "subagents", priority: 100, slot: "composer-dock-process-group", Component: BackgroundSubagentDockGroup } as never);
    return r;
  });
  return (
    <Host state={fold(spawn("a1", "probe", "Background probe for dock repro", "running"))} registry={registry}>
      <div className="flex min-h-[260px] flex-col justify-end bg-[var(--bg-primary)] p-3">
        <ComposerDock session={session} cwd="/tmp/repro" openLane={open} onOpenLaneChange={setOpen} />
      </div>
    </Host>
  );
}

// ---------------------------------------------------------------------------------------------
// Decision 2: ordering vs externalize-flows-and-subagents (relocation of the plugin)
// ---------------------------------------------------------------------------------------------

const Box = ({ title, children, tone }: { title: string; children: ReactNode; tone?: "ok" | "warn" }) => (
  <div
    className={`min-w-0 flex-1 rounded-lg border p-2.5 text-xs ${
      tone === "warn"
        ? "border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]"
        : "border-[var(--border-secondary)] bg-[var(--bg-secondary)] text-[var(--text-primary)]"
    }`}
  >
    <div className="mb-1 font-semibold">{title}</div>
    <div className="text-[var(--text-secondary)]">{children}</div>
  </div>
);
const Arrow = ({ label }: { label: string }) => (
  <div className="flex shrink-0 flex-col items-center justify-center px-1 text-[10px] text-[var(--text-tertiary)]">
    <span>{label}</span>
    <span aria-hidden="true">→</span>
  </div>
);

function OrderingOption({ enforce }: { enforce: boolean }) {
  return (
    <div className="grid gap-3 bg-[var(--bg-primary)] p-3">
      <div className="flex items-stretch gap-1">
        <Box title="dock-background-roster-rows">MODIFIES background-subagent-display + agent-control-rendering; ADDS the phone requirement.</Box>
        <Arrow label={enforce ? "blocks" : "prose only"} />
        <Box title="externalize-flows-and-subagents (phase 8)" tone={enforce ? undefined : "warn"}>
          {enforce ? (
            <>
              dependencies.yaml gets <code>blocked_by: dock-background-roster-rows</code>; its background-subagent-display delta also REMOVES
              &quot;Background dock rows SHALL fit a phone-width screen&quot;. The dashboard deps gate refuses to ship it first.
            </>
          ) : (
            <>
              Unchanged. Nothing stops it shipping first; then this change MODIFIES requirements that no longer exist, and the ADDED phone
              requirement is left behind in this repo after relocation. Covered only by a Workflow follow-up note.
            </>
          )}
        </Box>
      </div>
      <div className="text-[11px] text-[var(--text-tertiary)]">
        {enforce ? "Touches another change's artifacts (2 small edits)." : "No edits outside this change."}
      </div>
    </div>
  );
}

const mock: Mock = {
  title: "Dock background subagents - roster rows",
  category: "Composer dock",
  frames: [
    {
      title: "Processes lane - desktop",
      width: 760,
      why: "Chat cards use RosterRow since #1259; the dock should too, keeping its elapsed + Stop.",
      current: <Dock variant="current" />,
      proposed: <Dock variant="proposed" />,
    },
    {
      title: "Processes lane - phone",
      phone: true,
      why: "Phone: no bg- id, controls wrap, asking not pinned + 2-line question.",
      current: <Dock variant="current" phone />,
      proposed: <Dock variant="proposed" phone />,
    },
    {
      title: "Diagnostic - claims alone, producer 0.10.0 frames (details.background: true)",
      width: 560,
      why: "Real reducer + real claims render the background row: the plugin renders fine from correct data.",
      proposed: <ClaimsOnly withFlag />,
    },
    {
      title: "Diagnostic - frames WITHOUT details.background",
      width: 560,
      why: "No flag: the row moves to the foreground group. A missing row = frames never arrive.",
      proposed: <ClaimsOnly withFlag={false} />,
    },
    {
      title: "Diagnostic - real ComposerDock + real claims",
      width: 640,
      why: "Today's dock (post /btw) shows the row (expand the lane): the dock-missing bug is upstream of the reducer.",
      proposed: <RealDockOne />,
    },
    {
      title: "Decision 1A - wide asking rows: accept (approved look)",
      width: 760,
      why: "Two pinned asking rows with long questions fill the 200px lane; running rows scroll under them.",
      proposed: <Dock variant="proposed" height="none" tall />,
    },
    {
      title: "Decision 1B - wide asking rows: clamp to 3 lines + toggle",
      width: 760,
      why: "Same toggle as the phone, 3 lines on wide screens; more running rows stay in view.",
      proposed: <Dock variant="proposed" height="clamp3" tall />,
    },
    {
      title: "Decision 1C - wide asking rows: cap pinned block at 120px",
      width: 760,
      why: "Full questions kept; the pinned block scrolls inside, running rows stay visible below.",
      proposed: <Dock variant="proposed" height="cap" tall />,
    },
    {
      title: "Decision 2A - ordering: enforce in externalize's artifacts",
      width: 760,
      why: "Deps gate enforces this change first; the relocation also removes the new phone requirement.",
      proposed: <OrderingOption enforce />,
    },
    {
      title: "Decision 2B - ordering: follow-up note only",
      width: 760,
      why: "No edits to the other change; ordering is only written down.",
      proposed: <OrderingOption enforce={false} />,
    },
  ],
};
export default mock;
