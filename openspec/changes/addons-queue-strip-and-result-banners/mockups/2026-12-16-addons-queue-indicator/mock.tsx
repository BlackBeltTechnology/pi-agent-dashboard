// Live mock: package queue (installs, updates, removes) + "reload after their turn" result.
// Direction picked by the user after the six-ideas round:
//  - Inside Settings: a SLIM bar (28px) at the bottom of the Add-ons page that takes its own layout
//    space (the content area shrinks; nothing is covered). Running, failures, and the result.
//  - Outside Settings: NO running banner. One banner per queue run in the shared top-right stack, only on
//    an error or when the run finishes; it updates in place (error -> finished) and stays first; newer
//    banners stack under it; every banner has an x. Uses the real `Toast` primitive.
//  - While Settings is open, other banners do NOT float (today they sit on the Settings title bar /
//    close x): they dock into the same bottom strip as extra lines; the content area shrinks to fit.
// Real `SettingsPage` / `DashboardPage` + real `packageQueue` store driven by `pi-package-event` frames.
// Static frames ("photos"): no scripts. Design Read: product-ui · calm · VARIANCE 2 / MOTION 1 / DENSITY 7.

import { Toast, type ToastMessage } from "@app/components/primitives/Toast.tsx";
import { packageQueue } from "@app/lib/package/package-queue.ts";
import { DashboardPage, locateSession } from "@locate/dashboard-page.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { mdiAlertCircleOutline, mdiCheck, mdiClose, mdiInformationOutline, mdiLoading } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock, type ScriptStep } from "mock-site/kit";
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import data from "../../../fix-addons-browse-schema-drift/mockups/2026-12-16-addons-search-outline/packages.fixture.json";

const W = 1200;
const H = 820;
const PH = 760;
/** running · running with a failure · finished · finished with a failure */
type Stage = "running" | "running-error" | "done" | "done-error";

interface Pkg { name: string; description?: string; types?: string[] }
const fx = (): Fixtures => ({
  http: {
    "GET /api/packages/recommended": () => ({ success: true, data: data.recommended }),
    "GET /api/packages/search": (r) => {
      const q = r.url.searchParams.get("q") ?? "";
      const base = data.popular as { total: number; packages: Pkg[] };
      const packages = base.packages.filter((p) => !q || `${p.name} ${p.description}`.toLowerCase().includes(q.toLowerCase()));
      return { success: true, data: { total: packages.length, packages } };
    },
  },
  har,
});

// ---- Queue driver: real protocol frames into the real store (per pane) ----
const FLOWS = "npm:@blackbelt-technology/pi-flows";
const WEB = "npm:pi-web-access";
const JOBS = [
  { id: "j1", kind: "package", action: "install", source: FLOWS, label: "pi-flows", position: 0 },
  { id: "j2", kind: "package", action: "install", source: WEB, label: "pi-web-access", position: 1 },
  { id: "j3", kind: "package", action: "update", source: "npm:pi-image-fit", label: "pi-image-fit", position: 2 },
] as const;
const send = (detail: object) => window.dispatchEvent(new CustomEvent("pi-package-event", { detail }));
const ok = (j: (typeof JOBS)[number], success = true) => send({ type: "package_operation_complete", operationId: j.id, source: j.source, action: j.action, success, ...(success ? {} : { error: "npm ERR! 404 Not Found - GET https://registry.npmjs.org/pi-web-access" }) });
function QueueDriver({ stage }: { stage: Stage }) {
  useEffect(() => {
    const err = stage.endsWith("error");
    if (stage === "running") {
      send({ type: "package_queue_state", running: JOBS[0], queued: JOBS.slice(1) });
      send({ type: "package_progress", operationId: "j1", event: { source: FLOWS, action: "install", type: "progress", message: "npm install @blackbelt-technology/pi-flows" } });
      return;
    }
    send({ type: "package_queue_state", running: JOBS[0], queued: JOBS.slice(1) });
    ok(JOBS[0]);
    send({ type: "package_queue_state", running: JOBS[1], queued: [JOBS[2]] });
    ok(JOBS[1], !err);
    send({ type: "package_queue_state", running: JOBS[2], queued: [] });
    if (stage === "running-error") return;
    ok(JOBS[2]);
    send({ type: "package_queue_state", running: null, queued: [] });
    send({ type: "package_queue_drained", reloaded: 0, deferred: 2, failed: err ? 1 : 0 });
  }, [stage]);
  return null;
}
const useQueueKey = () => useSyncExternalStore((cb) => packageQueue.subscribe(cb), () => `${packageQueue.getView().running?.id ?? ""}|${packageQueue.getDrainNotice() ? 1 : 0}`);

// ---- Inside Settings: slim bar that takes its own space ----
const BAR_H = 28;
const LINK = "focus-ring rounded px-1 font-medium text-[var(--text-primary)] underline underline-offset-2 hover:opacity-80";
const SEV: Record<string, string> = { error: "text-[var(--severity-error-fg)]", success: "text-[var(--severity-success-fg)]", warning: "text-[var(--severity-warning-fg)]" };
/** A banner docked as one strip line (Settings open): same text, action and x as the floating one. */
function DockedLine({ m }: { m: ToastMessage }) {
  return (
    <div data-testid="queue-bar-banner" style={{ height: BAR_H }} className={`flex items-center gap-2 border-t border-[var(--border-secondary)] px-3 text-xs ${SEV[m.variant ?? ""] ?? "text-[var(--text-secondary)]"}`}>
      <Icon path={m.variant === "error" ? mdiAlertCircleOutline : m.variant === "success" ? mdiCheck : mdiInformationOutline} size={0.5} aria-hidden className="shrink-0" />
      <span className="min-w-0 flex-1 truncate">{m.text}</span>
      {m.action ? <button type="button" className={LINK}>{m.action.label}</button> : null}
      <button type="button" aria-label="Dismiss" className="focus-ring inline-flex size-6 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-hover)]"><Icon path={mdiClose} size={0.5} aria-hidden /></button>
    </div>
  );
}
function SlimBar({ stage, docked }: { stage: Stage; docked: ToastMessage[] }) {
  useQueueKey();
  const run = stage.startsWith("running");
  const err = stage.endsWith("error");
  const n = stage === "running" ? 1 : 3;
  const text = run
    ? `${n === 1 ? "Installing pi-flows" : "Updating pi-image-fit"} · ${n} of ${JOBS.length}${n === 1 ? " · 2 queued" : ""}`
    : err ? "2 done" : "3 done · Reload all sessions?";
  return (
    <div className="bg-[var(--bg-secondary)]">
    {docked.map((m) => <DockedLine key={m.id} m={m} />)}
    <div role="status" data-testid="queue-bar" style={{ height: BAR_H }}
      className="flex items-center gap-2 border-t border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3 text-xs text-[var(--text-secondary)]">
      <Icon path={run ? mdiLoading : mdiCheck} size={0.5} spin={run} aria-hidden className="shrink-0" />
      <span className="min-w-0 flex-1 truncate">{text}</span>
      {err ? (
        <span className="flex shrink-0 items-center gap-1 text-[var(--severity-error-fg)]">
          <Icon path={mdiAlertCircleOutline} size={0.5} aria-hidden />1 failed
          <button type="button" className={LINK}>Show</button>
        </span>
      ) : null}
      {err && !run ? <span className="shrink-0">· Reload all sessions?</span> : null}
      {!run ? <button type="button" className={LINK} data-testid="queue-bar-reload">Reload</button> : null}
      {!run ? (
        <button type="button" aria-label="Don't reload" className="focus-ring inline-flex size-6 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-hover)]">
          <Icon path={mdiClose} size={0.5} aria-hidden />
        </button>
      ) : null}
    </div>
    </div>
  );
}

// ---- Measuring (NO nodes are ever inserted into the real page) ----
// All panes share the site's React root; a node inserted into a React-managed container makes React's
// removeChild throw on pane unmount and blanks the whole site. Space is reserved with CSS only and the
// mock paints in its own layer at the measured spot.
type Box = { top: number; left: number; width: number; height: number };
const boxOf = (el: Element, o: DOMRect): Box => { const r = el.getBoundingClientRect(); return { top: r.top - o.top, left: r.left - o.left, width: r.width, height: r.height }; };
const same = (a: Box[], b: Box[]) => a.length === b.length && a.every((x, i) => Math.abs(x.top - b[i].top) < 0.5 && Math.abs(x.left - b[i].left) < 0.5 && Math.abs(x.width - b[i].width) < 0.5 && Math.abs(x.height - b[i].height) < 0.5);
function useBoxes(root: React.RefObject<HTMLDivElement | null>, selector: string): Box[] {
  const [boxes, setBoxes] = useState<Box[]>([]);
  // useEffect, not useLayoutEffect: the parent's ref is attached after a child's layout effects run.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const o = el.getBoundingClientRect();
      const next = [...el.querySelectorAll(selector)].map((x) => boxOf(x, o));
      setBoxes((cur) => (same(cur, next) ? cur : next));
    };
    measure();
    const mo = new MutationObserver(measure);
    mo.observe(el, { childList: true, subtree: true, attributes: true, characterData: true });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    el.addEventListener("scroll", measure, true); // mock-only: keep painted parts glued while the pane scrolls
    return () => { mo.disconnect(); ro.disconnect(); el.removeEventListener("scroll", measure, true); };
  }, [root, selector]);
  return boxes;
}
const CONTENT = '[data-testid="settings-content"]';
function BarOverlay({ root, stage, docked }: { root: React.RefObject<HTMLDivElement | null>; stage: Stage; docked: ToastMessage[] }) {
  const [c] = useBoxes(root, CONTENT);
  if (!c) return null;
  // Sits in the space the content area gave up (margin-bottom), directly under it: never on top of it.
  return <div className="absolute z-20" style={{ left: c.left, width: c.width, top: c.top + c.height }}><SlimBar stage={stage} docked={docked} /></div>;
}
// ---- Outside Settings: banners in the real Toast stack (error / finished only) ----
const OTHER: ToastMessage = { id: 2, text: "Session docs-refresh started", variant: "neutral", noAutoDismiss: true };
const queueBanner = (stage: Stage): ToastMessage | null => {
  if (stage === "running") return null; // no running banner
  if (stage === "running-error") return { id: 1, key: "pkg-run", variant: "error", noAutoDismiss: true, text: "pi-web-access failed to install." };
  if (stage === "done") return { id: 1, key: "pkg-run", variant: "success", noAutoDismiss: true, text: "Installed 3 add-ons. Reload all sessions?", action: { label: "Reload", onClick: () => {} } };
  return { id: 1, key: "pkg-run", variant: "error", noAutoDismiss: true, text: "Installed 2 of 3 add-ons. pi-web-access failed.\nReload all sessions?", action: { label: "Reload", onClick: () => {} } };
};

// Accepted phone wrap fixes (PageHeader, tab bar, PackageRow) + shipped Browse summary / green box hidden.
const FIXES = `
.queue-fix [data-testid="queue-summary"],.queue-fix [data-testid="queue-drain-notice"]{display:none}
.queue-fix [data-testid="settings-page-header"]{flex-wrap:wrap;row-gap:.5rem}
.queue-fix [data-testid="settings-page-header"] > div:first-child{min-width:12rem}
.queue-fix [data-testid="addons-tabs"]{overflow-x:auto;flex-wrap:nowrap;scrollbar-width:none}
.queue-fix [data-testid="addons-tabs"] [role="tab"]{white-space:nowrap;flex-shrink:0}
.queue-fix [data-testid] > div.flex.items-center.justify-between.gap-2{flex-wrap:wrap;row-gap:.25rem}
.queue-fix [data-testid] > div.flex.items-center.justify-between.gap-2 > div.min-w-0.flex-1{min-width:10rem}
.queue-fix.bar [data-testid="settings-content"]{margin-bottom:var(--bar-h)}
`;

/** Static setup ("photo", no script): open a tab and scroll this pane's own scroller to a part.
 *  Strips `?tab=` right after: every pane shares the site URL, and the page reads its tab from it. */
function useStaticState(root: React.RefObject<HTMLDivElement | null>, tab?: "discover", scrollTo?: string) {
  useEffect(() => {
    const el = root.current;
    if (!el || (!tab && !scrollTo)) return;
    let tabDone = !tab;
    let done = false;
    const step = () => {
      if (done) return;
      if (!tabDone) {
        const t = el.querySelector<HTMLElement>(`[data-testid="addons-tab-${tab}"]`);
        if (!t) return;
        t.click();
        tabDone = true;
        const u = new URL(window.location.href);
        if (u.searchParams.has("tab")) { u.searchParams.delete("tab"); window.history.replaceState(window.history.state, "", u); }
      }
      if (!scrollTo) { done = true; return; }
      const target = el.querySelector<HTMLElement>(scrollTo);
      if (!target) return;
      for (let s = target.parentElement; s && s !== el; s = s.parentElement) {
        const cs = getComputedStyle(s);
        if (/(auto|scroll)/.test(cs.overflowY) && s.scrollHeight > s.clientHeight) {
          s.scrollTop += target.getBoundingClientRect().top - s.getBoundingClientRect().top - s.clientHeight / 3;
          break;
        }
      }
      done = true;
    };
    step();
    const mo = new MutationObserver(step);
    mo.observe(el, { childList: true, subtree: true, attributes: true });
    const stop = setTimeout(() => mo.disconnect(), 8000);
    return () => { mo.disconnect(); clearTimeout(stop); };
  }, [root, tab, scrollTo]);
}

type Surface = "settings" | "dashboard";
function Page({ side, stage, phone, surface, n, tip, banners, tab }: {
  side: "current" | "proposed"; stage: Stage; phone?: boolean; surface: Surface; n: number; tip: string;
  banners: ToastMessage[]; tab?: "discover";
}) {
  const ref = useRef<HTMLDivElement>(null);
  useStaticState(ref, tab);
  const p = side === "proposed";
  const bar = p && surface === "settings";
  const docked = bar ? banners : []; // Settings open: banners dock into the strip instead of floating
  const page = (
    <div ref={ref} className={p ? `queue-fix${bar ? " bar" : ""}` : undefined}
      // translateZ(0): the real Toast is position:fixed; this keeps it inside the pane.
      style={{ height: phone ? PH : H, position: "relative", transform: "translateZ(0)", ["--bar-h" as string]: `${BAR_H * (1 + docked.length)}px` }}>
      <QueueDriver stage={stage} />
      <style>{FIXES}</style>
      {bar ? <BarOverlay root={ref} stage={stage} docked={docked} /> : null}
      {surface === "dashboard"
        ? <DashboardPage sessions={SESSIONS} open="s-login" phone={phone} part={<div />} />
        : <SettingsPage page="add-ons" />}
      <Toast messages={bar ? [] : banners} onDismiss={() => {}} />
    </div>
  );
  return side === "current" ? <Issue n={n} tip={tip} block>{page}</Issue> : <Fix n={n} tip={tip} block>{page}</Fix>;
}

const SESSIONS = [
  locateSession("s-login", "fix-login-redirect", "/Users/dev/work/web-app", { status: "running" } as never),
  locateSession("s-export", "add-billing-export", "/Users/dev/work/web-app", { status: "running" } as never),
  locateSession("s-docs", "docs-refresh", "/Users/dev/work/handbook"),
];

// ---- Static frames ("photos") ----
const spot = (say: string, target: string): ScriptStep => ({ say, target, act: "spot" });
const BROWSE: ScriptStep = { say: "Open the Browse tab", target: "addons-tab-discover", act: "click", expect: "package-search-input" };
const CUR_SET = "Queue shows only on Browse";
const CUR_DASH = "No word of failures or results here";
const CUR_STACK = "Banner floats over the Settings header";

type F = { title: string; n: number; stage: Stage; why: string; fix: string; cur: string; phone?: boolean; surface?: Surface; cb?: ToastMessage[]; pb?: ToastMessage[]; tab?: "discover" };
const fr = (o: F) => {
  const surface = o.surface ?? "settings";
  return {
    title: o.title, ...(o.phone ? { phone: true } : { width: W }), fixtures: fx, why: o.why,
    ...(surface === "dashboard" ? { clockAt: "2026-11-27T10:00:00Z" } : {}), // = LOCATE_NOW: ages read 42m
    current: <Page side="current" stage={o.stage} phone={o.phone} surface={surface} n={o.n} tip={o.cur} banners={o.cb ?? []} tab={o.tab} />,
    proposed: <Page side="proposed" stage={o.stage} phone={o.phone} surface={surface} n={o.n} tip={o.fix} banners={o.pb ?? []} tab={o.tab} />,
  };
};
const qb = (s: Stage) => { const b = queueBanner(s); return b ? [b] : []; };

const located = (h: number): ReactNode => <div style={{ height: h }}><QueueDriver stage="running" /><SettingsPage page="add-ons" /></div>;
const mock: Mock = {
  title: "Add-ons - queue: slim bar in Settings + result banners",
  category: "Settings",
  locate: {
    page: located(H), fixtures: fx, width: W, height: H,
    script: [BROWSE, spot("Queue summary + reload notice", "search-bar")],
    phone: { page: located(PH), fixtures: fx, script: [BROWSE, spot("Queue summary + reload notice", "search-bar")] },
  },
  frames: [
    fr({ title: "Settings - running", n: 1, stage: "running", cur: CUR_SET, why: "One 28px line at the bottom of the Add-ons page, on every tab. The content area gives up those 28px, so the bar covers nothing.", fix: "Strip: running job, 1 of 3" }),
    fr({ title: "Settings - a job failed, queue goes on", n: 2, stage: "running-error", cur: CUR_SET, why: "The failure joins the same line, in red, with Show (opens the failed row's tab). The queue keeps going.", fix: "Strip: '1 failed · Show'" }),
    fr({ title: "Settings - finished", n: 3, stage: "done", tab: "discover", cur: CUR_SET, why: "The line reads the result and asks before reloading (like the Reopen offer); x drops the reload. Replaces the green box.", fix: "Strip asks: Reload all sessions?" }),
    fr({ title: "Settings - phone", n: 4, stage: "running", phone: true, cur: CUR_SET, why: "Same line at 375px, above the bottom edge; the list scrolls above it.", fix: "Strip on phone" }),
    fr({ title: "Outside Settings - a job failed", n: 5, stage: "running-error", surface: "dashboard", cur: CUR_DASH, pb: qb("running-error"), why: "No banner while it just runs. A failure raises the queue's one banner: red, x, stays (Retry lives on the row).", fix: "Error banner, first in the stack" }),
    fr({ title: "Outside Settings - finished", n: 6, stage: "done", surface: "dashboard", cur: CUR_DASH, pb: qb("done"), why: "When the run ends the same banner asks: Reload all sessions? Reload acts, x declines (nothing reloads until asked).", fix: "Banner asks: Reload all sessions?" }),
    fr({ title: "Outside Settings - same banner updated, newer one under it", n: 7, stage: "done-error", surface: "dashboard", cur: CUR_DASH, pb: [...qb("done-error"), OTHER], why: "The error banner turned into the result + reload question in place and stayed first (Retry lives on the failed row); a newer banner stacked under it. Each has x.", fix: "One banner per run; newer under it" }),
    fr({ title: "Settings open - banners dock into the strip", n: 8, stage: "running", cur: CUR_STACK, cb: [OTHER], pb: [OTHER], why: "While Settings is open nothing floats: other banners become extra strip lines (same text, action, x) and the content area shrinks by one line each. The queue line has no banner here: the strip already is it.", fix: "Banner docked as a strip line" }),
    fr({ title: "Settings open - banners dock into the strip (phone)", n: 9, stage: "running", phone: true, cur: CUR_STACK, cb: [OTHER], pb: [OTHER], why: "Same on phone: nothing covers the header or the tabs.", fix: "Docked banner on phone" }),
  ],
};
export default mock;
