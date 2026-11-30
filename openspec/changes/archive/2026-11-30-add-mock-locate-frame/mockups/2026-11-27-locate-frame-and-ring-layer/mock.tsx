// Explore-mode idea board for the mock loop itself (no change yet).
// Part 1 - LOCATE frame: every mock starts by showing WHERE the part lives in the full page
//          and HOW a user navigates there. Six presentation ideas (A-F), same target:
//          the question node of the flow panel (adopt-flow-parent-mailbox, frame 1).
// Part 2 - RING LAYER: the kit ring is `outline` + `outline-offset: 4px` on a wrapper span
//          (packages/mockup-loop/site/site.css .mk-ring). It is CLIPPED by the pane edge /
//          overflow ancestors and COVERED by positioned neighbours. Four render ideas (R1-R4)
//          against the same three stress scenarios; Current = today's real kit `Fix`.
// Real components: FlowDashboard (+ real reducer state). The page shell around it (sidebar,
// session rows, phone list) is a STAND-IN drawn with app tokens; the shipped version would
// mount the real App shell with fixtures.
// Pending change: add-mock-locate-frame (+ ring overlay layer).
import { FlowDashboard } from "@flows/client/FlowDashboard.tsx";
import { setFlowCollapsed } from "@flows/client/flow-collapse-storage.ts";
import { reduceFlowEvent } from "@flows/flow-reducer.ts";
import type { FlowState } from "@flows/types.ts";
import { UiPrimitiveProvider } from "@rt/index.ts";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import { createSlotRegistry, PluginContextProvider } from "@rt/host.ts";
import { mdiChevronLeft, mdiFolderOutline, mdiHelpCircleOutline, mdiMenu } from "@mdi/js";
import { Icon } from "@mdi/react";
import { DashboardPage, locateSession, sessionTarget } from "@locate/dashboard-page.tsx";
import { Fix, Issue, type Mock, type ScriptStep, Tap } from "mock-site/kit";
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// ── Flow state (real reducer, same data as the flow-question-nodes mock) ──

const noop = () => {};
const registry = createHostPrimitiveRegistry();
const slots = createSlotRegistry();

const STEPS = [
  { id: "plan", stepType: "agent", agent: "planner", blockedBy: [] },
  { id: "implement", stepType: "agent", agent: "implementer", blockedBy: ["plan"] },
  { id: "gate", stepType: "fork", blockedBy: [], branches: { ship: "release", rework: "implement" } },
  { id: "release", stepType: "agent", agent: "releaser", blockedBy: [] },
];
type Ev = [string, Record<string, unknown>];
function fold(events: Ev[]): FlowState {
  let s: FlowState | null = null;
  let seq = 0;
  for (const [eventType, data] of events) s = reduceFlowEvent(s, { seq: ++seq, timestamp: seq, sessionId: "mock", eventType, data } as never);
  return s as FlowState;
}
const START: Ev = ["flow_started", { flowName: "ship-feature", task: "Add /api/flows/history", steps: STEPS, autonomousMode: false }];
const ASKING = fold([
  START,
  ["flow_agent_started", { agentName: "planner", stepId: "plan" }],
  ["flow_agent_complete", { agentName: "planner", stepId: "plan", result: { success: true } }],
  ["flow_agent_started", { agentName: "implementer", stepId: "implement" }],
]);
const Q_ID = "? REST or tRPC";
const NODE = `[data-node="${Q_ID}"]`;
function withQuestion(base: FlowState): FlowState {
  const agents = new Map(base.agents);
  agents.set(Q_ID, { agentName: Q_ID, stepId: Q_ID, status: "running", blockedBy: ["implement"], recentTools: [], detailHistory: [] } as never);
  return { ...base, agents, dagSteps: [...(base.dagSteps ?? []), { id: Q_ID, stepType: "agent", blockedBy: ["implement"] }] } as FlowState;
}
const ASKED = withQuestion(ASKING);

function OpenChip() {
  return (
    <span data-testid="loc-open-chip" className="text-[10px] px-1.5 py-0.5 rounded border whitespace-nowrap inline-flex items-center gap-0.5 border-purple-500/40 text-purple-400 bg-purple-500/10">
      <Icon path={mdiHelpCircleOutline} size={0.4} /> 1 open
    </span>
  );
}

/** Real FlowDashboard. `sid` must be unique per instance (collapse state is keyed by it). */
function Panel({ sid }: { sid: string }) {
  setFlowCollapsed(sid, ["dashboard"], false);
  return (
    <UiPrimitiveProvider value={registry}>
      <PluginContextProvider registry={slots}>
        <FlowDashboard flowState={ASKED} sessionId={sid} onAbort={noop} onToggleAutonomous={noop} onDismiss={noop} headerActions={<OpenChip />} />
      </PluginContextProvider>
    </UiPrimitiveProvider>
  );
}

// ── Shared CSS for this board (spotlight, zoom, idea rings) ──

const CSS = `
@keyframes loc-in { from { opacity: 0; transform: scale(1.25) } to { opacity: 1; transform: scale(1) } }
@keyframes loc-pulse { 0%,100% { box-shadow: 0 0 0 0 rgba(34,197,94,.7) } 50% { box-shadow: 0 0 0 8px rgba(34,197,94,0) } }
.loc-spot { position: absolute; pointer-events: none; border: 3px solid var(--accent-green); border-radius: 10px;
  box-shadow: 0 0 0 9999px rgba(0,0,0,.55); animation: loc-in .35s ease-out; z-index: 40; }
.loc-spot-label { position: absolute; left: 0; top: calc(100% + 8px); white-space: nowrap; padding: 4px 8px; border-radius: 6px;
  background: var(--accent-green); color: #fff; font: 600 12px/1.3 system-ui; }
.loc-pulse { animation: loc-pulse 1.6s ease-in-out infinite; box-shadow: none; }
@keyframes loc-zoom { 0%,28% { transform: translate(0,0) scale(1) } 50%,86% { transform: translate(var(--zx),var(--zy)) scale(2.2) } 100% { transform: translate(0,0) scale(1) } }
.loc-zoom { transform-origin: 0 0; animation: loc-zoom 10s ease-in-out infinite; }
.lab-badge { position: absolute; left: 4px; top: 4px; z-index: 2147483000; min-width: 22px; height: 22px; border-radius: 11px;
  background: var(--accent-green); color: #fff; font: 700 12px/22px system-ui; text-align: center; pointer-events: none; }
.lab-r1 { position: relative; display: grid; outline: 3px solid var(--accent-green); outline-offset: -3px; border-radius: 12px; }
.lab-r2 { position: relative; display: grid; isolation: isolate; }
.lab-r2::after { content: ""; position: absolute; inset: 0; border: 3px solid var(--accent-green); border-radius: 12px; z-index: 2147483000; pointer-events: none; }
`;
const Css = () => <style>{CSS}</style>;

// ── Spotlight: dims the page, rings the target, labels it ──

function Spot({ root, sel, label }: { root: RefObject<HTMLDivElement | null>; sel: string; label: string }) {
  const [r, setR] = useState<{ l: number; t: number; w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    let raf = 0;
    const tick = () => {
      const rt = root.current;
      const t = rt?.querySelector(sel);
      if (rt && t) {
        const a = rt.getBoundingClientRect();
        const b = t.getBoundingClientRect();
        const s = a.width / rt.offsetWidth || 1; // root may be scaled (minimap, storyboard, zoom)
        const n = { l: (b.left - a.left) / s - 6, t: (b.top - a.top) / s - 6, w: b.width / s + 12, h: b.height / s + 12 };
        setR((p) => (p && Math.abs(p.l - n.l) + Math.abs(p.t - n.t) + Math.abs(p.w - n.w) < 0.5 ? p : n));
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [root, sel]);
  if (!r) return null;
  return (
    <div data-testid="loc-spot" className="loc-spot" style={{ left: r.l, top: r.t, width: r.w, height: r.h }}>
      <span className="loc-spot-label">1 You are here: {label}</span>
    </div>
  );
}

/** Spot turns on when the pointer (script cursor) reaches the target. */
function useHoverSpot(root: RefObject<HTMLDivElement | null>, always: boolean): boolean {
  const [on, setOn] = useState(always);
  useEffect(() => {
    const el = root.current;
    const h = (e: Event) => { if ((e.target as Element | null)?.closest?.(NODE)) setOn(true); };
    el?.addEventListener("pointerover", h);
    return () => el?.removeEventListener("pointerover", h);
  }, [root]);
  return on;
}

// ── Stand-in desktop shell (sidebar + session view) ──

const SESSIONS = [
  { id: "flows", title: "flows-history-api", sub: "ship-feature · implement · 1 open", dot: "bg-[var(--accent-blue)]" },
  { id: "rings", title: "fix-mock-rings", sub: "idle · 12m ago", dot: "bg-[var(--text-tertiary)]" },
  { id: "rel", title: "release-0.31", sub: "done · 2h ago", dot: "bg-[var(--accent-green)]" },
];

function SessionRow({ s, active, onOpen, tap }: { s: (typeof SESSIONS)[number]; active?: boolean; onOpen?: () => void; tap?: boolean }) {
  const row = (
    <button type="button" data-testid={`loc-session-${s.id}`} onClick={onOpen}
      className={`w-full text-left rounded-lg border px-2.5 py-2 ${active ? "border-[var(--accent-blue)] bg-[var(--bg-tertiary)]" : "border-[var(--border-subtle)] bg-[var(--bg-primary)] hover:bg-[var(--bg-hover)]"}`}>
      <span className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]"><span className={`w-2 h-2 rounded-full ${s.dot}`} />{s.title}</span>
      <span className="block text-[11px] text-[var(--text-tertiary)] mt-0.5 pl-4">{s.sub}</span>
    </button>
  );
  return tap ? <Tap>{row}</Tap> : row;
}

function SessionView({ sid, compact }: { sid: string; compact?: boolean }) {
  return (
    <div className="flex flex-col h-full min-h-0">
      {compact ? null : (
        <div className="flex items-center gap-2 px-3 py-2 border-b border-[var(--border-subtle)] shrink-0">
          <span className="text-sm font-semibold text-[var(--text-primary)]">flows-history-api</span>
          <span className="text-xs text-[var(--text-secondary)]">~/Projects/pi-agent-dashboard</span>
        </div>
      )}
      <div className="shrink-0 p-2"><Panel sid={sid} /></div>
      <div className="flex-1 min-h-0 flex flex-col gap-2 p-3 text-sm">
        <div className="self-end max-w-[75%] rounded-xl bg-[var(--bg-tertiary)] px-3 py-2 text-[var(--text-primary)]">/ship-feature Add /api/flows/history</div>
        <div className="max-w-[85%] rounded-lg border border-dashed border-[var(--border-secondary)] px-2 py-1 text-[11px] text-[var(--text-tertiary)]">flow:mail - implement asks: Use REST or tRPC for /api/flows/history? [REST, tRPC]</div>
      </div>
      <div className="shrink-0 m-2 rounded-xl border border-[var(--border-secondary)] px-3 py-2 text-sm text-[var(--text-secondary)]">Message...</div>
    </div>
  );
}

function FullPage({ sid, open: open0 = false, spot: spot0 = false, tapSession }: { sid: string; open?: boolean; spot?: boolean; tapSession?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(open0);
  const spot = useHoverSpot(root, spot0);
  return (
    <div ref={root} data-testid="loc-page" className="relative flex overflow-hidden bg-[var(--bg-primary)] text-[var(--text-primary)]" style={{ width: 1100, height: 640 }}>
      <Css />
      <aside data-testid="loc-sidebar" style={{ width: 270 }} className="shrink-0 flex flex-col gap-2 p-3 border-r border-[var(--border-subtle)] bg-[var(--bg-secondary)]">
        <div className="text-sm font-semibold mb-1">PI Dashboard</div>
        <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]"><Icon path={mdiFolderOutline} size={0.55} />pi-agent-dashboard</div>
        {SESSIONS.map((s) => <SessionRow key={s.id} s={s} active={open && s.id === "flows"} onOpen={s.id === "flows" ? () => setOpen(true) : undefined} tap={tapSession && s.id === "flows"} />)}
      </aside>
      <main className="flex-1 min-w-0">
        {open ? <SessionView sid={sid} /> : (
          <div className="h-full grid place-items-center text-sm text-[var(--text-tertiary)]">Select a session</div>
        )}
      </main>
      {open && spot ? <Spot root={root} sel={NODE} label="question node" /> : null}
    </div>
  );
}

/** Renders a 1100x640 page scaled down, inert. */
function Mini({ scale, children }: { scale: number; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-[var(--border-secondary)] overflow-hidden" style={{ width: 1100 * scale, height: 640 * scale }}>
      <div style={{ width: 1100, height: 640, transform: `scale(${scale})`, transformOrigin: "0 0", pointerEvents: "none" }}>{children}</div>
    </div>
  );
}

const PATH = ["Sidebar", "pi-agent-dashboard", "flows-history-api", "Flow panel", "? REST or tRPC"];

// ── A: cursor walk + spotlight ──

const WALK: ScriptStep[] = [
  { say: "Start: the dashboard, sessions sidebar", act: "hover", target: "loc-sidebar" },
  { say: "Open session flows-history-api", act: "click", target: "loc-session-flows", expect: '[data-testid="flow-dashboard"]' },
  { say: "Flow panel header: 1 open question", act: "hover", target: "loc-open-chip" },
  { say: "You are here: the question node", act: "hover", target: NODE, expect: '[data-testid="loc-spot"]' },
  { say: "The frames below zoom into this part", act: "wait", target: "loc-spot", timeout: 2500 },
];

// ── B: zoom from full page into the part ──

function ZoomLocate() {
  const wrap = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState({ x: 0, y: 0 });
  useEffect(() => {
    const id = setTimeout(() => {
      const inner = wrap.current?.firstElementChild as HTMLElement | null;
      const t = inner?.querySelector(NODE);
      if (!inner || !t) return;
      const a = inner.getBoundingClientRect();
      const b = t.getBoundingClientRect();
      const s = a.width / inner.offsetWidth || 1;
      const cx = (b.left - a.left + b.width / 2) / s;
      const cy = (b.top - a.top + b.height / 2) / s;
      const Z = 2.2; // target centred in the 1100x640 viewport, page edges never shown
      const clamp = (v: number, lo: number) => Math.min(0, Math.max(lo, v));
      setShift({ x: clamp(550 - Z * cx, 1100 - Z * 1100), y: clamp(320 - Z * cy, 640 - Z * 640) });
    }, 400);
    return () => clearTimeout(id);
  }, []);
  const n = PATH.length;
  const chipCss = PATH.map((_, i) => {
    const on = Math.round(4 + (i * 24) / n);
    return `@keyframes loc-chip-${i} { 0%,${on - 1}% { background: transparent; color: var(--text-tertiary) } ${on}%,92% { background: var(--accent-green); color: #fff } 100% { background: transparent } }`;
  }).join("\n");
  return (
    <div className="flex flex-col gap-2">
      <Css />
      <style>{chipCss}</style>
      <div className="rounded-lg border border-[var(--border-secondary)] overflow-hidden" style={{ width: 1100, height: 640 }}>
        <div ref={wrap}>
          <div className="loc-zoom" style={{ ["--zx" as string]: `${shift.x}px`, ["--zy" as string]: `${shift.y}px` }}><FullPage sid="zB" open spot /></div>
        </div>
      </div>
      <nav className="flex flex-wrap items-center gap-1 text-xs">
        {PATH.map((p, i) => (
          <span key={p} className="flex items-center gap-1">
            {i ? <span className="text-[var(--text-tertiary)]">›</span> : null}
            <span className="px-2 py-0.5 rounded-full border border-[var(--border-secondary)]" style={{ animation: `loc-chip-${i} 10s infinite` }}>{p}</span>
          </span>
        ))}
      </nav>
    </div>
  );
}

// ── C: minimap pinned beside the detail ──

function MinimapLocate({ sid }: { sid: string }) {
  return (
    <div className="flex gap-4 items-start">
      <Css />
      <div className="flex-1 min-w-0"><Fix n={1} tip="The part under review" block><Panel sid={sid} /></Fix></div>
      <aside className="shrink-0 flex flex-col gap-2" style={{ width: 340 }}>
        <span className="text-[11px] uppercase tracking-wide text-[var(--text-tertiary)]">Where this lives</span>
        <div className="loc-pulse rounded-lg"><Mini scale={0.3}><FullPage sid={`${sid}-map`} open spot /></Mini></div>
        <ol className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
          {PATH.map((p, i) => (
            <li key={p} className="flex items-center gap-2">
              <span className={`w-5 h-5 rounded-full grid place-items-center text-[10px] font-bold ${i === PATH.length - 1 ? "bg-[var(--accent-green)] text-white" : "bg-[var(--bg-tertiary)]"}`}>{i + 1}</span>{p}
            </li>
          ))}
        </ol>
        <span className="text-[11px] text-[var(--text-tertiary)]">Click the map: plays the Locate walk (A).</span>
      </aside>
    </div>
  );
}

// ── D: phone walk ──

function PhonePage({ sid }: { sid: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const spot = useHoverSpot(root, false);
  return (
    <div ref={root} data-testid="loc-page" style={{ height: 780 }} className="relative w-full overflow-hidden bg-[var(--bg-primary)] text-[var(--text-primary)]">
      <Css />
      <div className="flex h-full transition-transform duration-300" style={{ width: "200%", transform: open ? "translateX(-50%)" : "none" }}>
        <div data-testid="loc-sidebar" className="w-1/2 h-full flex flex-col gap-2 p-3">
          <div className="flex items-center gap-2 text-sm font-semibold"><Icon path={mdiMenu} size={0.8} />PI Dashboard</div>
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] mt-1"><Icon path={mdiFolderOutline} size={0.55} />pi-agent-dashboard</div>
          {SESSIONS.map((s) => <SessionRow key={s.id} s={s} onOpen={s.id === "flows" ? () => setOpen(true) : undefined} />)}
        </div>
        <div className="w-1/2 h-full flex flex-col min-h-0">
          <div className="flex items-center gap-1 px-2 py-2 border-b border-[var(--border-subtle)] text-sm font-semibold">
            <button type="button" onClick={() => setOpen(false)} aria-label="Back"><Icon path={mdiChevronLeft} size={0.9} /></button>flows-history-api
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">{open ? <SessionView sid={sid} compact /> : null}</div>
        </div>
      </div>
      {open && spot ? <Spot root={root} sel={NODE} label="question node" /> : null}
    </div>
  );
}

// ── E: breadcrumb strip only ──

function BreadcrumbLocate({ sid }: { sid: string }) {
  return (
    <div className="flex flex-col gap-3">
      <nav className="flex flex-wrap items-center gap-1 text-xs" aria-label="Where this lives">
        {PATH.map((p, i) => (
          <span key={p} className="flex items-center gap-1">
            {i ? <span className="text-[var(--text-tertiary)]">›</span> : null}
            {i === PATH.length - 1
              ? <Fix n={2} tip="Path ends at the reviewed part"><span className="px-2 py-0.5 rounded-full bg-[var(--accent-green)] text-white">{p}</span></Fix>
              : <span className="px-2 py-0.5 rounded-full border border-[var(--border-secondary)] text-[var(--text-secondary)]">{p}</span>}
          </span>
        ))}
        <button type="button" className="ml-2 px-2 py-0.5 rounded border border-[var(--border-secondary)] text-[var(--text-secondary)]">▶ Play path</button>
      </nav>
      <Fix n={1} tip="The part under review" block><Panel sid={sid} /></Fix>
    </div>
  );
}

// ── Part 2: ring idea components + stress lab ──

type RingC = (p: { n: number; children: ReactNode }) => ReactNode;

const KitRing: RingC = ({ n, children }) => <Fix n={n} tip={`Today's kit ring ${n}`} block>{children}</Fix>;
const R1Inset: RingC = ({ n, children }) => <div className="lab-r1">{children}<span className="lab-badge">{n}</span></div>;
const R2After: RingC = ({ n, children }) => <div className="lab-r2">{children}<span className="lab-badge">{n}</span></div>;

/** R3: ring drawn on a body-level layer above everything, clipped to what is actually visible. */
type Box4 = { t: number; r: number; b: number; l: number };
const SPACE = 8; // 4px gap + 3px stroke + 1px air between the ring and anything else

/** Margin the wrapper needs so ring + component fit inside clip boxes and between siblings.
 *  Distances are measured WITHOUT the current margin, so the result is stable (no feedback loop). */
function fitMargin(el: HTMLElement, cur: Box4, space: Box4 = { t: SPACE, r: SPACE, b: SPACE, l: SPACE }): Box4 {
  const rc = el.getBoundingClientRect();
  const need = { t: 0, r: 0, b: 0, l: 0 };
  const want = (k: keyof Box4, dist: number) => { need[k] = Math.max(need[k], Math.ceil(space[k] - dist)); };
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
    const c = p.getBoundingClientRect();
    want("l", rc.left - cur.l - (c.left + p.clientLeft));
    want("r", c.left + p.clientLeft + p.clientWidth - (rc.right + cur.r));
    const top = rc.top - c.top - p.clientTop + p.scrollTop; // position in the scroll content, scroll-independent
    want("t", top - cur.t);
    want("b", p.scrollHeight - cur.b - (top + rc.height));
  }
  want("l", rc.left - cur.l);
  want("r", document.documentElement.clientWidth - (rc.right + cur.r));
  // Neighbour = nearest element before / after in flow: climb through wrappers (display: contents,
  // or an only child) until a sibling exists, stopping at a clip box.
  const near = (dir: "previousElementSibling" | "nextElementSibling") => {
    for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
      if (n[dir]) return n[dir]!.getBoundingClientRect();
      const ps = n.parentElement && getComputedStyle(n.parentElement);
      if (ps && (ps.overflowX !== "visible" || ps.overflowY !== "visible")) return undefined;
    }
    return undefined;
  };
  const prev = near("previousElementSibling");
  const next = near("nextElementSibling");
  if (prev && prev.height) want("t", rc.top - cur.t - prev.bottom);
  if (next && next.height) want("b", next.top - (rc.bottom + cur.b));
  return need;
}

function LayerRing({ n, children, fit, thin }: { n: number; children: ReactNode; fit?: boolean; thin?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [b, setB] = useState<{ l: number; t: number; r: number; bt: number } | null>(null);
  const [m, setM] = useState<Box4>({ t: 0, r: 0, b: 0, l: 0 });
  const mRef = useRef(m);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const el = ref.current;
      if (el && fit) {
        const nm = fitMargin(el, mRef.current);
        const c = mRef.current;
        if (nm.t !== c.t || nm.r !== c.r || nm.b !== c.b || nm.l !== c.l) { mRef.current = nm; setM(nm); }
      }
      if (el) {
        const rc = el.getBoundingClientRect();
        let l = rc.left - 4, t = rc.top - 4, r = rc.right + 4, bt = rc.bottom + 4; // thin: 2px line, 2px gap
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
          const cs = getComputedStyle(p);
          if (cs.overflowX !== "visible" || cs.overflowY !== "visible") {
            const c = p.getBoundingClientRect();
            l = Math.max(l, c.left + 2); t = Math.max(t, c.top + 2); r = Math.min(r, c.right - 2); bt = Math.min(bt, c.bottom - 2);
          }
        }
        l = Math.max(l, 2); t = Math.max(t, 2); r = Math.min(r, innerWidth - 2); bt = Math.min(bt, innerHeight - 2);
        const nb = r > l && bt > t ? { l, t, r, bt } : null;
        setB((p) => (p && nb && p.l === nb.l && p.t === nb.t && p.r === nb.r && p.bt === nb.bt) || p === nb ? p : nb);
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [fit]);
  // Badge straddles the top edge (tab), flips inside when the top is clamped.
  const layer = b
    ? <div style={{ position: "fixed", left: b.l, top: b.t, width: b.r - b.l, height: b.bt - b.t, zIndex: 2147483645, pointerEvents: "none", border: `${thin ? 2 : 3}px solid var(--accent-green)`, borderRadius: 12 }}>
        <span className="lab-badge" style={{ left: 10, top: b.t >= 14 ? -13 : 2 }}>{n}</span>
      </div>
    : null;
  return (
    <div ref={ref} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", minWidth: 0, flexShrink: 0, margin: `${m.t}px ${m.r}px ${m.b}px ${m.l}px` }}>
      {children}{layer ? createPortal(layer, document.body) : null}
    </div>
  );
}
const R3Layer: RingC = ({ n, children }) => <LayerRing n={n}>{children}</LayerRing>;
const R3Fit: RingC = ({ n, children }) => <LayerRing n={n} fit>{children}</LayerRing>;
const R3Thin: RingC = ({ n, children }) => <LayerRing n={n} thin>{children}</LayerRing>;

/** KEEP today's kit ring (outline + badge) unchanged; only add the fit margin around it.
 *  Room per side = outline (4px offset + 3px stroke) or the badge's overhang, whichever is larger, + 1px air. */
function FitBox({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [m, setM] = useState<Box4>({ t: 0, r: 0, b: 0, l: 0 });
  const mRef = useRef(m);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const el = ref.current;
      if (el) {
        const rc = el.getBoundingClientRect();
        const badge = el.querySelector(".mk-ring-n")?.getBoundingClientRect();
        const space = {
          t: Math.max(SPACE, badge ? Math.ceil(rc.top - badge.top) + 1 : 0),
          r: SPACE,
          b: SPACE,
          l: Math.max(SPACE, badge ? Math.ceil(rc.left - badge.left) + 1 : 0),
        };
        const nm = fitMargin(el, mRef.current, space);
        const c = mRef.current;
        if (nm.t !== c.t || nm.r !== c.r || nm.b !== c.b || nm.l !== c.l) { mRef.current = nm; setM(nm); }
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  return <div ref={ref} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", minWidth: 0, flexShrink: 0, margin: `${m.t}px ${m.r}px ${m.b}px ${m.l}px` }}>{children}</div>;
}
const KitFit: RingC = ({ n, children }) => <FitBox><Fix n={n} tip={`Today's kit ring ${n}, fitted`} block>{children}</Fix></FitBox>;
/** Same, but ring 2 is pinned in its hover state so a still screenshot shows both states. */
const KitFitHot: RingC = ({ n, children }) => (
  <div data-hot={n === 2 ? "" : undefined} style={{ display: "contents" }}><KitFit n={n}>{children}</KitFit></div>
);

// Rest-state variants of the SAME kit ring (outline kept, shown fully on hover / focus / #ref target).
const HOT = (v: string) => `.${v} .mk-ring:hover, .${v} .mk-ring:focus-visible, .${v} .mk-ring:target, .${v} [data-hot] .mk-ring`;
const VARIANT_CSS = `
/* O1 badge only at rest */
.vo1 .mk-ring.mk-ok { outline-color: transparent; }
${HOT("vo1")} { outline-color: var(--mk-ok); }
/* O2 faint dashed at rest */
.vo2 .mk-ring.mk-ok { outline: 1px dashed color-mix(in srgb, var(--mk-ok) 55%, transparent); outline-offset: 4px; }
${HOT("vo2")} { outline: 3px solid var(--mk-ok); }
/* O3 corner brackets at rest: edges stay free, extent still readable */
.vo3 .mk-ring.mk-ok { outline-color: transparent; }
.vo3 .mk-ring.mk-ok::after { content: ""; position: absolute; inset: -7px; pointer-events: none; border-radius: 0;
  --c: var(--mk-ok); --l: 14px; --w: 3px;
  background:
    linear-gradient(var(--c),var(--c)) top left / var(--l) var(--w) no-repeat, linear-gradient(var(--c),var(--c)) top left / var(--w) var(--l) no-repeat,
    linear-gradient(var(--c),var(--c)) top right / var(--l) var(--w) no-repeat, linear-gradient(var(--c),var(--c)) top right / var(--w) var(--l) no-repeat,
    linear-gradient(var(--c),var(--c)) bottom left / var(--l) var(--w) no-repeat, linear-gradient(var(--c),var(--c)) bottom left / var(--w) var(--l) no-repeat,
    linear-gradient(var(--c),var(--c)) bottom right / var(--l) var(--w) no-repeat, linear-gradient(var(--c),var(--c)) bottom right / var(--w) var(--l) no-repeat; }
${HOT("vo3")} { outline-color: var(--mk-ok); }
/* O4 badge only at rest; hover = outline + dim everything else in the pane */
.vo4 .mk-ring.mk-ok { outline-color: transparent; }
${HOT("vo4")} { outline-color: var(--mk-ok); z-index: 30; box-shadow: 0 0 0 9999px rgba(0,0,0,.45); }
`;
function Variant({ v, sid }: { v: string; sid: string }) {
  return <div className={v}><style>{VARIANT_CSS}</style><RingLab R={KitFitHot} sid={sid} /></div>;
}

/** R4: the ring wraps the pane's whole content -> the pane frame itself is the ring; nothing drawn over content. */
function PaneRing({ n, tip, children }: { n: number; tip: string; children: ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-2 px-2 py-1 text-[11px] font-semibold text-white" style={{ background: "var(--accent-green)" }}>
        <span className="rounded-full bg-white/25 px-1.5">{n}</span>whole pane: {tip}
      </div>
      {children}
      {createPortal(<div style={{ position: "fixed", inset: 0, zIndex: 2147483645, pointerEvents: "none", boxShadow: "inset 0 0 0 4px var(--accent-green)" }} />, document.body)}
    </div>
  );
}

function Card({ title, sub, coverTop }: { title: string; sub: string; coverTop?: boolean }) {
  return (
    <div className="relative shrink-0 rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-primary)] px-3 py-2.5 overflow-hidden">
      {coverTop ? <div className="absolute inset-x-0 top-0 h-7 z-10 bg-[var(--bg-tertiary)] px-3 text-[11px] leading-7 text-[var(--text-secondary)]">z-10 header strip</div> : null}
      <div className={`text-sm font-medium text-[var(--text-primary)] ${coverTop ? "mt-6" : ""}`}>{title}</div>
      <div className="text-[11px] text-[var(--text-tertiary)]">{sub}</div>
    </div>
  );
}

function RingLab({ R, sid }: { R: RingC; sid: string }) {
  return (
    <div className="flex flex-col gap-3 pb-4 bg-[var(--bg-secondary)]">
      <Css />
      <span className="px-2 pt-2 text-[11px] text-[var(--text-tertiary)]">S1 ring around a full-width panel (pane edge)</span>
      <R n={1}><Panel sid={sid} /></R>
      <span className="px-2 text-[11px] text-[var(--text-tertiary)]">S2 card in a stack, 4px gap, inside a scroll box</span>
      <div className="overflow-auto flex flex-col gap-1" style={{ height: 200 }}>
        <Card title="nightly-deps-audit" sub="schedule · 0 2 * * *" />
        <R n={2}><Card title="daily-continuity" sub="schedule · 0 10 * * *" /></R>
        <Card title="pr-triage" sub="schedule · */30 * * * *" />
        <Card title="release-notes" sub="manual" />
      </div>
      <span className="px-2 text-[11px] text-[var(--text-tertiary)]">S3 card with its own z-10 header strip</span>
      <div className="px-2"><R n={3}><Card title="flows-history-api" sub="running · 1 open" coverTop /></R></div>
    </div>
  );
}

// ── Page ──

// ── Locate (shipped form): the shared dashboard page, real shell parts, walk to the question node ──

const LOC_CWD = "/home/dev/pi-agent-dashboard";
const LOC_FLOWS = "5f0c3a10-7b2e-4d6a-9c11-2e8f4a6b0d31";
const LOC_SESSIONS = [
  locateSession(LOC_FLOWS, "flows-history-api", LOC_CWD, { status: "active" }),
  locateSession("8a41d2c7-1e5b-4f90-b3a6-7c2d9e0f5a12", "fix-mock-rings", LOC_CWD),
  locateSession("c3e9b7f1-6d20-4a8c-9e45-1b7a3f2d8c60", "release-0.31", "/home/dev/pi-site", { status: "ended" }),
];
const LOCATE_PAGE = (phone?: boolean) => (
  <DashboardPage phone={phone} sessions={LOC_SESSIONS} part={<div className="p-2"><Panel sid={phone ? "locP" : "locD"} /></div>} />
);

const mock: Mock = {
  title: "Mock loop - Locate frame + ring layer (ideas)",
  category: "Mock site",
  locate: {
    page: LOCATE_PAGE(),
    clockAt: "2026-11-27T10:00:00Z",
    script: [
      { say: "Start: the dashboard, sessions sidebar", act: "hover", target: "locate-sidebar" },
      { say: "Open session flows-history-api", act: "click", target: sessionTarget(LOC_FLOWS), expect: '[data-testid="flow-dashboard"]' },
      { say: "Flow panel header: 1 open question", act: "hover", target: "loc-open-chip" },
      { say: "the question node", act: "spot", target: NODE },
    ],
    phone: {
      page: LOCATE_PAGE(true),
      clockAt: "2026-11-27T10:00:00Z",
      script: [
        { say: "Start: the session list", act: "hover", target: sessionTarget(LOC_FLOWS) },
        { say: "Open session flows-history-api", act: "click", target: sessionTarget(LOC_FLOWS), expect: '[data-testid="mobile-shell"][data-depth="1"]' },
        { say: "the question node", act: "spot", target: NODE },
      ],
    },
  },
  frames: [
    {
      title: "Locate A - cursor walk + spotlight (desktop)",
      why: "Frame 0 of every mock: real path from the landing page to the part, then dim everything else.",
      width: 1100,
      proposed: <FullPage sid="lA" />,
      script: WALK,
      clockAt: "2026-11-27T10:00:00Z",
    },
    {
      title: "Locate B - zoom from the full page into the part",
      why: "Whole page first, then the camera zooms onto the part while the path chips light up.",
      width: 1120,
      proposed: <ZoomLocate />,
    },
    {
      title: "Locate C - minimap pinned beside every detail frame",
      why: "Each detail frame carries a small live map of the page with the part ringed, plus the numbered path.",
      width: 1040,
      current: <Issue n={1} tip="Part shown with no page and no path" block><Panel sid="cC" /></Issue>,
      proposed: <MinimapLocate sid="cP" />,
    },
    {
      title: "Locate D - phone walk",
      why: "Phone navigation differs (list, then detail): the walk runs in a real 375px pane.",
      phone: true,
      proposed: <PhonePage sid="lD" />,
      script: WALK,
    },
    {
      title: "Locate E - breadcrumb strip only",
      why: "Cheapest: a static path above the part; Play path would open walk A.",
      width: 980,
      current: <Issue n={1} tip="Part shown with no page and no path" block><Panel sid="eC" /></Issue>,
      proposed: <BreadcrumbLocate sid="eP" />,
    },
    {
      title: "Locate F - storyboard (no animation)",
      why: "The same path as still frames: also the reduced-motion form of A.",
      width: 580,
      steps: [
        { label: "sessions list", proposed: <Mini scale={0.5}><FullPage sid="f1" tapSession /></Mini> },
        { label: "session open", proposed: <Mini scale={0.5}><FullPage sid="f2" open /></Mini> },
        { label: "you are here", proposed: <Mini scale={0.5}><FullPage sid="f3" open spot /></Mini> },
      ],
    },
    {
      title: "Ring R1 - inset outline",
      why: "Outline drawn inside the box: never clipped by the pane edge, but children paint over it (S3).",
      phone: true,
      current: <RingLab R={KitRing} sid="r1c" />,
      proposed: <RingLab R={R1Inset} sid="r1p" />,
    },
    {
      title: "Ring R2 - pseudo-element above the children",
      why: "::after inside an isolated ring: beats its own children, still loses to later siblings and portals.",
      phone: true,
      current: <RingLab R={KitRing} sid="r2c" />,
      proposed: <RingLab R={R2After} sid="r2p" />,
    },
    {
      title: "Ring R3 - overlay layer, clipped to the visible box",
      why: "Ring on a body-level layer at max z, rect tracked per frame, clamped to clip ancestors and the pane.",
      phone: true,
      current: <RingLab R={KitRing} sid="r3c" />,
      proposed: <RingLab R={R3Layer} sid="r3p" />,
    },
    {
      title: "Ring R4 - the pane itself is the ring (your screenshot)",
      why: "Ring around a pane's whole content becomes the pane frame + label strip; nothing drawn over the part.",
      phone: true,
      current: <Fix n={1} tip="Count on the phone bar" block><Panel sid="r4c" /></Fix>,
      proposed: <PaneRing n={1} tip="Count on the phone bar"><Panel sid="r4p" /></PaneRing>,
    },
    {
      title: "Ring R3 + fit margin - ring and part always both fit",
      why: "R3 layer, plus margin where the ring would hit a clip box or a neighbour: never trimmed onto the part.",
      phone: true,
      current: <RingLab R={KitRing} sid="r5c" />,
      proposed: <RingLab R={R3Fit} sid="r5p" />,
    },
    {
      title: "Ring - today's outline kept + fit margin",
      why: "Same kit outline and badge as today; only a margin where they would hit an edge or a neighbour.",
      phone: true,
      current: <RingLab R={KitRing} sid="r6c" />,
      proposed: <RingLab R={KitFit} sid="r6p" />,
    },
    {
      title: "Ring rest O1 - number only, outline on hover",
      why: "Nothing covers the part at rest; hover, focus or a #ref link shows the outline. Ring 2 shown hovered.",
      phone: true,
      current: <RingLab R={KitRing} sid="o1c" />,
      proposed: <Variant v="vo1" sid="o1p" />,
    },
    {
      title: "Ring rest O2 - faint dashed line, full outline on hover",
      why: "Extent stays readable at rest with a 1px dashed line; full outline on hover. Ring 2 shown hovered.",
      phone: true,
      current: <RingLab R={KitRing} sid="o2c" />,
      proposed: <Variant v="vo2" sid="o2p" />,
    },
    {
      title: "Ring rest O3 - corner brackets, full outline on hover",
      why: "Only the four corners at rest: edges and neighbours stay free, extent still clear. Ring 2 shown hovered.",
      phone: true,
      current: <RingLab R={KitRing} sid="o3c" />,
      proposed: <Variant v="vo3" sid="o3p" />,
    },
    {
      title: "Ring rest O4 - number only, hover spotlights the part",
      why: "Number only at rest; hover outlines the part and dims the rest of the pane. Ring 2 shown hovered.",
      phone: true,
      current: <RingLab R={KitRing} sid="o4c" />,
      proposed: <Variant v="vo4" sid="o4p" />,
    },
    {
      title: "Ring - best practice: overlay, never moves layout",
      why: "Like DevTools / Figma highlights: drawn on top, 2px line 2px out, clamped inside any edge that would cut it.",
      phone: true,
      current: <RingLab R={KitRing} sid="bpc" />,
      proposed: <RingLab R={R3Thin} sid="bpp" />,
    },
  ],
};

export default mock;
