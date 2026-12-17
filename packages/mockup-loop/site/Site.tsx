// GENERIC mock site shell — English only, no app names.
// Sidebar (search + categories, newest first) | frames: Current | Proposed side by side.
// Decisions per MOCK PAGE are READ-ONLY here: written by the `mock-decide` CLI to
// <mockDir>/decision.json, refreshed live. Only open mocks are listed unless
// "Show accepted / rejected". Fixture-backed and scripted panes run in their own
// isolated same-origin document (`?pane=`). A mock's Locate frame (full page + walk to
// the part) renders first, scaled to the column. Decided mocks are closed: never imported
// (`closed` lists id / status / note), a reference to one shows its closed entry. The mock list comes from the hot-accepting
// store (`mock-store.ts`): a mock-set change updates the page in place. See change:
// add-live-component-mock-site, add-mock-site-exact-env, add-mock-locate-frame, mock-site-load-budget, fix-mock-site-stability.

import { MOCK_CONFIG } from "virtual:mock-site/config";
import { type CSSProperties, createContext, type ReactElement, type ReactNode, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { frameworkProblem } from "../src/mock-site/frameworks.mjs";
import { parseRef } from "../src/mock-site/refs.mjs";
import { BASE, fromChildFrame, isOpaque, originOk, postTarget, readStore, writeStore } from "./frame-env.ts";
import { type HoldKind, pageHeldRegistry } from "./held-registry.ts";
import { type Decision, type Frame, InPlayer, locateProblems, MAX_WHY, type Mock, paneContent, RefBase, RefLink, refId, type Status, tipsOf } from "./kit.tsx";
import { type MockSnapshot, useMocks } from "./mock-store.ts";
import { createMountQueue } from "./mount-queue.ts";
import { Part } from "./part-boundary.tsx";
import { parsePlace, pinHash, PLACE_KEY, restoreY } from "./place.ts";
import { scriptSig } from "./script-sig.ts";

type M = Mock & { id: string };
type Closed = MockSnapshot["closed"][number];
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const frameText = (m: M, f: Frame) => fold([m.id, m.title, m.category, m.change ?? "", f.title, f.why ?? "", ...(f.steps ?? []).map((s) => s.label),
  ...tipsOf([f.current, f.proposed, ...(f.steps ?? []).map((s) => s.proposed)])].join(" "));
/** Everything the shell derives from one store snapshot (computed once per snapshot). */
interface Derived {
  all: M[];
  closed: Closed[];
  /** Locate problems per mock (`NO LOCATE`, …): problem list, sidebar entry, title row, `mock-check <id>`. */
  locateProblems: Map<string, string[]>;
  /** Load errors, step / framework / Locate problems, in that order. */
  problems: string[];
}
const derivedOf = new WeakMap<MockSnapshot, Derived>();
function derive(s: MockSnapshot): Derived {
  const hit = derivedOf.get(s);
  if (hit) return hit;
  const all: M[] = s.mocks.map(({ id, mock }) => ({ ...mock, id }));
  /** `script` + `steps`: script wins; `steps` + panes: steps win. Both reported as problems. */
  const step = all.flatMap((m) => m.frames.flatMap((f, i) => (f.script?.length && f.steps?.length
    ? [`${m.id} frame ${i + 1}: script and steps both set (script runs)`]
    : !f.script?.length && f.steps?.length && (f.current !== undefined || f.proposed !== undefined)
      ? [`${m.id} frame ${i + 1}: steps and current/proposed both set (steps shown)`] : [])));
  const fw = all.flatMap((m) => { const p = frameworkProblem(m.framework); return p ? [`${m.id}: ${p}`] : []; });
  const locate = new Map(all.map((m) => [m.id, locateProblems(m)]));
  const loc = all.flatMap((m) => locate.get(m.id)!.map((p) => `${m.id}: ${p}`));
  const d: Derived = { all, closed: s.closed, locateProblems: locate, problems: [...s.errors, ...step, ...fw, ...loc] };
  derivedOf.set(s, d);
  return d;
}
const useDerived = (): Derived => derive(useMocks());

/** Locate pseudo-frames: `locate` (desktop page) and `locate-phone` (375px pane). Not in `m.frames`. */
type LocateKind = "locate" | "locate-phone";
const LOCATE_W = 1100, LOCATE_H = 640, LOCATE_PHONE_H = 760;
const isLocate = (n: string | undefined): n is LocateKind => n === "locate" || n === "locate-phone";
const locateKinds = (m: M): LocateKind[] => (m.locate ? (m.locate.phone ? ["locate", "locate-phone"] : ["locate"]) : []);
/** Page size of a Locate pane (phone: 375 wide). */
const locateSize = (m: M, k: LocateKind) => (k === "locate"
  ? { w: m.locate!.width ?? LOCATE_W, h: m.locate!.height ?? LOCATE_H }
  : { w: 375, h: m.locate!.phone!.height ?? LOCATE_PHONE_H });
/** The Locate walk as a scripted frame, so panes reuse fixtures, clock, script runner and step gate. */
function locateFrame(m: M, k: LocateKind): Frame | undefined {
  const walk = k === "locate" ? m.locate : m.locate?.phone;
  if (!walk) return undefined;
  const { w, h } = locateSize(m, k);
  const page = <div className="mk-locate-page" style={{ width: k === "locate" ? w : "100%", height: h }}>{walk.page}</div>;
  return { title: k === "locate" ? "Locate" : "Locate (phone)", proposed: page, script: walk.script, fixtures: walk.fixtures, clockAt: walk.clockAt, phone: k === "locate-phone" };
}
const locateText = (m: M) => fold([m.id, m.title, m.category, m.change ?? "", "locate", ...[m.locate, m.locate?.phone].flatMap((w) => (w?.script ?? []).map((s) => s.say))].join(" "));
const scripted = (f: Frame | undefined) => !!f?.script?.length;
/** A pane needs its own document: phone viewport, fixtures, or a script. */
const fixturesOf = (m: M, f: Frame) => f.fixtures ?? m.fixtures;
const isolated = (m: M, f: Frame) => !!f.phone || !!fixturesOf(m, f) || scripted(f);
/** Every pane spec that renders in its own document (`?pane=`): Locate, isolated sides, phone step panes. `mock-check` measures each. */
const isoPanes = (m: M): string[] => [
  ...locateKinds(m).map((k) => `${m.id}/${k}/proposed`),
  ...m.frames.flatMap((f, i) => {
    const ref = `${m.id}/${i + 1}`;
    if (!scripted(f) && f.steps?.length) return f.phone ? f.steps.map((_, k) => `${ref}/proposed/step-${k + 1}`) : [];
    if (!isolated(m, f)) return [];
    return [...(f.current !== undefined ? ["current"] : []), "proposed"].map((sd) => `${ref}/${sd}`);
  }),
];
/** A closed (decided) mock: id, status, note and how to bring it back; its frames are never loaded. */
function ClosedEntry({ c }: { c: Closed }): ReactElement {
  return (
    <section className="mk-change mk-closed-entry" data-mk-closed={c.id}>
      <header className={`mk-ch mk-st-${c.status}`}>
        <div>
          <h1>{c.id} <RefLink to={c.id} className="mk-ref">#{c.id}</RefLink></h1>
          <div className="mk-meta"><span className={`mk-pill mk-${c.status}`}><span className="d" />{`${c.status} by ${c.by}`}</span></div>
          {c.note ? <p className="mk-note">{c.note}</p> : null}
          <p className="mk-reopen">Closed, so its frames are not loaded. To show them again: <code>{`mock-decide reopen ${c.id}`}</code></p>
        </div>
      </header>
    </section>
  );
}
const drives = (f: Frame, side: "current" | "proposed") => scripted(f) && ((f.side ?? "proposed") === "both" || (f.side ?? "proposed") === side);
const letter = (k: number) => String.fromCharCode(97 + k);
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

/**
 * Hold on leave: while `active`, call `onAway(kind)` when `ref` is fully out of view (`view`) or the tab is hidden
 * (`tab`, wins), and `onBack()` when it is visible again. Reviewer input does not matter, and the page is never
 * scrolled to bring `ref` back. See change: fix-mock-site-stability (design D2).
 */
function useHoldWhenAway(ref: { current: HTMLElement | null }, active: boolean, onAway: (kind: HoldKind) => void, onBack: () => void): void {
  const cbs = useRef({ onAway, onBack });
  cbs.current = { onAway, onBack };
  useEffect(() => {
    const el = ref.current;
    if (!active || !el) return;
    let inView = true;
    let away: HoldKind | null = null;
    const sync = () => {
      const next: HoldKind | null = document.hidden ? "tab" : inView ? null : "view";
      if (next === away) return;
      away = next;
      if (next) cbs.current.onAway(next);
      else cbs.current.onBack();
    };
    const io = new IntersectionObserver((es) => { inView = es[es.length - 1].isIntersecting; sync(); });
    io.observe(el);
    document.addEventListener("visibilitychange", sync);
    return () => { io.disconnect(); document.removeEventListener("visibilitychange", sync); };
  }, [ref, active]);
}

/** Steps side by side: each card is a ref target `<id>/<n>/proposed/step-<k>`. */
function Strip({ f, base, n }: { f: Frame; base: string; n: number }): ReactElement {
  return (
    <div className="mk-strip">
      {f.steps!.map((s, k) => (
        <div key={k} className="mk-step-wrap">
          {k > 0 ? <span className="mk-arrow" aria-hidden>→</span> : null}
          <div className="mk-step" id={refId(`${base}/step-${k + 1}`)} style={{ width: f.phone ? 375 : f.width ?? 300 }}>
            <RefLink to={`${base}/step-${k + 1}`} className="mk-step-l"><b>{n}{letter(k)}</b> {s.label}</RefLink>
            {f.phone ? <PaneFrame spec={`${base}/step-${k + 1}`} phone /> : <div className="mk-canvas">{paneContent(f, s.proposed)}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Steps animated in one pane: stopped until ▶ is clicked, then 2.5 s per step, once (Replay
 * restarts). A dot jumps to its step. Leaving (scrolled away, tab hidden) holds it on its step; it continues
 * when visible again. Phone players load only the shown step.
 */
function Player({ f, n, base }: { f: Frame; n: number; base: string }): ReactElement {
  const steps = f.steps!;
  const phone = !!f.phone;
  const [k, setK] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [touched, setTouched] = useState(false);
  const [away, setAway] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!playing || away) return;
    // Plays once: stops on the last step.
    const t = setInterval(() => setK((x) => { if (x + 1 >= steps.length) { setPlaying(false); return x; } return x + 1; }), 2500);
    return () => clearInterval(t);
  }, [playing, away, steps.length]);
  useEffect(() => { if (!playing) setAway(false); }, [playing]);
  useHoldWhenAway(box, playing, () => setAway(true), () => setAway(false));
  return (
    <div className="mk-player" ref={box} style={{ width: phone ? undefined : f.width ?? 320 }}>
      <div className={`mk-canvas mk-stage${phone ? " mk-stage-phone" : ""}`}>
        <InPlayer.Provider value={true}>
          {steps.map((s, i) => <div key={i} className={`mk-scene${i === k ? " on" : ""}`} aria-hidden={i !== k} inert={i !== k}>{phone ? (i === k ? <PaneFrame spec={`${base}/step-${i + 1}`} phone lazy /> : null) : paneContent(f, s.proposed)}</div>)}
        </InPlayer.Provider>
        {!playing && !touched ? (
          <button type="button" className="mk-play-ov" aria-label="Play animation" onClick={() => { setTouched(true); setPlaying(true); }}>
            <span className="mk-play-ic" aria-hidden>▶</span><span>Play</span>
          </button>
        ) : null}
      </div>
      <div className="mk-dots">
        <button type="button" className="mk-btn mk-pp" onClick={() => { setTouched(true); if (!playing && k === steps.length - 1) setK(0); setPlaying((p) => !p); }}>{playing ? "Pause" : touched && k === steps.length - 1 ? "Replay" : "Play"}</button>
        {steps.map((s, i) => <button key={i} type="button" className={`mk-dot${i === k ? " on" : ""}`} aria-label={`Step ${n}${letter(i)} ${s.label}`} onClick={() => { setK(i); setPlaying(false); setTouched(true); }} />)}
        <span className="mk-dot-l">{n}{letter(k)} {steps[k].label}</span>
      </div>
    </div>
  );
}
/** Page overview: one caption card per frame, linking to `#<id>/<n>`. */
function Overview({ m }: { m: M }): ReactElement {
  return (
    <nav className="mk-ov" aria-label="Frames">
      {m.locate ? (
        <a href={`#${m.id}/locate`} className="mk-ov-card">
          <span className="mk-ov-n">L</span>
          <span className="mk-ov-b">
            <b>Locate</b>
            <span className="mk-ov-why">Where the part lives and how to get there</span>
            <span className="mk-ov-chips"><span className="mk-chip mk-chip-ok">{m.locate.script.length}-step walk</span>{m.locate.phone ? <span className="mk-chip">+ phone</span> : null}</span>
          </span>
        </a>
      ) : null}
      {m.frames.map((f, i) => (
        <a key={i} href={`#${m.id}/${i + 1}`} className="mk-ov-card">
          <span className="mk-ov-n">{i + 1}</span>
          <span className="mk-ov-b">
            <b>{f.title}</b>
            {f.why ? <span className="mk-ov-why">{f.why}</span> : null}
            <span className="mk-ov-chips"><Chips f={f} /></span>
          </span>
        </a>
      ))}
    </nav>
  );
}
function Chips({ f }: { f: Frame }): ReactElement {
  const phone = f.phone ? <span className="mk-chip">phone</span> : null;
  if (f.script?.length) return <><span className="mk-chip mk-chip-ok">{f.script.length}-step script</span>{phone}</>;
  if (f.steps?.length) return <><span className="mk-chip mk-chip-ok">{f.steps.length} steps{f.play ? " \u00b7 animated" : ""}</span>{phone}</>;
  return (
    <>
      {f.current !== undefined ? <span className="mk-chip">Current</span> : null}
      <span className="mk-chip mk-chip-ok">{f.current === undefined ? "New" : "Proposed"}</span>
      {phone}
    </>
  );
}
const Why = ({ why }: { why: string }): ReactElement => (
  <p className="mk-why">{why}{why.length > MAX_WHY ? <span className="mk-long mk-long-inline">WHY &gt; {MAX_WHY}</span> : null}</p>
);
/** A `steps` frame: strip by default, player when `play` (reduced motion: strip). */
function StepsPane({ f, n, base, reducedMotion }: { f: Frame; n: number; base: string; reducedMotion: boolean }): ReactElement {
  const side = `${base}/proposed`;
  return (
    <div className="mk-pair">
      <div className="mk-pane mk-pane-steps" id={refId(side)}>
        <RefLink to={side} className="mk-lab mk-ok">{f.steps!.length} steps</RefLink>
        <RefBase.Provider value={side}>
          {f.play && !reducedMotion ? <Player f={f} n={n} base={side} /> : <Strip f={f} base={side} n={n} />}
        </RefBase.Provider>
      </div>
    </div>
  );
}
const pane = (m: M, i: number, f: Frame, side: "current" | "proposed") =>
  isolated(m, f) ? <PaneFrame spec={`${m.id}/${i + 1}/${side}`} phone={!!f.phone} width={f.width} lazy={!f.phone} scripted={drives(f, side)} steps={f.script?.map((s) => s.say)} sig={scriptSig(f.script, fixturesOf(m, f))} />
    : <RefBase.Provider value={`${m.id}/${i + 1}/${side}`}><Part refText={`${m.id}/${i + 1}/${side}`} label="Pane"><div className="mk-canvas"><PaneContent f={f} node={side === "current" ? f.current : f.proposed} /></div></Part></RefBase.Provider>;

/** One frame: header, `why`, then Current | Proposed panes, its script, or its steps. */
function FrameView({ m, f, i, reducedMotion }: { m: M; f: Frame; i: number; reducedMotion: boolean }): ReactElement {
  const w = f.phone ? 375 : f.width ?? 640;
  const ref = `${m.id}/${i + 1}`;
  const side = (s: "current" | "proposed") => {
    const label = s === "current" ? "Current" : f.current === undefined ? "New" : "Proposed";
    return (
      <div className="mk-pane" id={refId(`${ref}/${s}`)} style={{ width: w }}>
        <RefLink to={`${ref}/${s}`} className={`mk-lab ${s === "current" ? "mk-bad" : "mk-ok"}`}>{label}</RefLink>
        {pane(m, i, f, s)}
      </div>
    );
  };
  return (
    <article id={refId(ref)} className="mk-frame">
      <div className="mk-fh">
        <RefLink to={ref} className="mk-fn">{i + 1}</RefLink>
        <span className="mk-ft">{f.title}</span>
        <RefLink to={ref} className="mk-ref">#{ref}</RefLink>
      </div>
      {f.why ? <Why why={f.why} /> : null}
      {!scripted(f) && f.steps?.length ? <StepsPane f={f} n={i + 1} base={ref} reducedMotion={reducedMotion} /> : (
        <div className="mk-pair">
          {f.current !== undefined ? side("current") : null}
          {side("proposed")}
        </div>
      )}
    </article>
  );
}
function useReducedMotion(): boolean {
  const [r, setR] = useState(reduced.matches);
  useEffect(() => { const on = () => setR(reduced.matches); reduced.addEventListener("change", on); return () => reduced.removeEventListener("change", on); }, []);
  return r;
}
const matches = (text: string, q: string) => fold(q).split(/\s+/).filter(Boolean).every((w) => text.includes(w));

type Theme = { id: string; label: string; attrs?: Record<string, string | null>; system?: { dark: string; light: string } };
const THEMES = MOCK_CONFIG.themes as Theme[];
const dark = matchMedia("(prefers-color-scheme: dark)");
function applyTheme(t: string) {
  let th = THEMES.find((x) => x.id === t) ?? THEMES[0];
  if (th.system) th = THEMES.find((x) => x.id === (dark.matches ? th.system!.dark : th.system!.light)) ?? th;
  if (!th.attrs) return;
  for (const [k, v] of Object.entries(th.attrs)) {
    if (v === null) document.documentElement.removeAttribute(k); else document.documentElement.setAttribute(k, v);
  }
}
const storedTheme = () => { const t = readStore("local", "mk-theme"); return THEMES.some((x) => x.id === t) ? t! : THEMES[0].id; };
/** Ring highlights on/off: `mk-rings=off` in localStorage -> `mk-no-rings` on <html>; panes follow via `storage`. */
const storedRings = () => readStore("local", "mk-rings") !== "off";
const applyRings = (on: boolean) => document.documentElement.classList.toggle("mk-no-rings", !on);

/** Content of `<side>` or `<side>/step-<k>` of a frame (undefined = no such pane). Script frames: either side. */
function paneNode(f: Frame | undefined, side: string | undefined, step: string | undefined): ReactNode {
  if (!f) return undefined;
  const sideNode = side === "current" ? f.current : side === "proposed" ? f.proposed : undefined;
  if (step === undefined) return sideNode;
  if (!/^step-[1-9]\d*$/.test(step)) return undefined;
  const k = Number(step.slice(5));
  if (f.script?.length) return k <= f.script.length ? sideNode : undefined;
  if (side !== "proposed") return undefined;
  return f.steps?.[k - 1]?.proposed;
}
/** `?pane=<id>/<frame>/<side>[/step-<k>]` renders one pane only, in its own document. */
const PANE = new URLSearchParams(location.search).get("pane");
// Highlights state before the pane's first render: rings never draw (or clamp) a line that is off.
if (PANE) applyRings(storedRings());
/**
 * The pane runtime of this document (started once, design D7) and its host: the runtime calls `ready` / `remount`
 * through `__mkPaneHost`, which every `PaneOnly` render points at itself, so a remounted `PaneOnly` keeps driving it.
 */
/** `paneContent` as a component: a throwing `surroundings` callback runs under the enclosing `Part` boundary. */
const PaneContent = ({ f, node }: { f: Frame; node: ReactNode }): ReactNode => paneContent(f, node);
type PaneWin = Window & { __mkRuntime?: { ready: boolean }; __mkPaneHost?: { ready: () => void; remount: () => Promise<void> } };
const paneWin = window as PaneWin;
function PaneOnly({ spec }: { spec: string }): ReactElement {
  const { all } = useDerived();
  const [id, n, side, step] = spec.split("/");
  const idx = /^[1-9]\d*$/.test(n ?? "") ? Number(n) - 1 : -1;
  const m = all.find((x) => x.id === id);
  const locate = isLocate(n);
  const f = m && locate ? locateFrame(m, n) : m?.frames[idx];
  const node = paneNode(f, locate && side !== "proposed" ? undefined : side, step);
  const runtime = !!m && !!f && node !== undefined && (!!fixturesOf(m, f) || scripted(f) || f.clockAt !== undefined);
  const [ready, setReady] = useState(() => !runtime || !!paneWin.__mkRuntime?.ready);
  const [gen, setGen] = useState(0);
  const committed = useRef<(() => void) | null>(null);
  useEffect(() => { committed.current?.(); committed.current = null; }, [gen]);
  // Point the runtime's host at this render.
  useLayoutEffect(() => {
    paneWin.__mkPaneHost = { ready: () => setReady(true), remount: () => new Promise<void>((r) => { committed.current = r; setGen((g) => g + 1); }) };
  });
  /** Posts the pane height on the next frame (one rAF-debounced trigger). */
  const kick = useRef<() => void>(() => {});
  // After the runtime's ready / remount commit: content changed.
  useLayoutEffect(() => { kick.current(); }, [ready, gen]);
  useEffect(() => {
    const apply = () => { applyTheme(storedTheme()); applyRings(storedRings()); };
    apply(); addEventListener("storage", apply); dark.addEventListener("change", apply);
    document.body.classList.add("mk-pane-only", f?.phone ? "mk-pane-phone" : "mk-pane-wide");
    if (locate) document.body.classList.add("mk-pane-locate");
    // Real scroll input over a pane counts as the reviewer leaving (play gate); scripted input is untrusted.
    const input = (e: Event) => { if (e.isTrusted) parent.postMessage({ mkInput: 1 }, postTarget()); };
    for (const ev of ["wheel", "touchmove", "keydown", "pointerdown"]) addEventListener(ev, input, { passive: true });
    // Height without polling: one rAF-debounced post, fed by every way content can change size (design D6).
    let raf = 0;
    let sent = -1;
    const post = () => {
      raf = 0;
      const h = document.documentElement.scrollHeight;
      if (h !== sent) { sent = h; parent.postMessage({ mkPane: spec, h }, postTarget()); }
    };
    const trigger = () => { if (!raf) raf = requestAnimationFrame(post); };
    kick.current = trigger;
    const ro = new ResizeObserver(trigger);
    ro.observe(document.documentElement); ro.observe(document.body);
    const mo = new MutationObserver(trigger);
    mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
    const settled = ["transitionend", "animationend", "load"];
    for (const ev of settled) addEventListener(ev, trigger, true);
    void document.fonts?.ready.then(trigger);
    trigger();
    // Parent asks where a ring sits (deep link to a ring inside this iframe).
    const onMsg = (e: MessageEvent) => {
      if (e.source !== parent || !originOk(e) || typeof e.data?.mkFind !== "string") return;
      if (document.body.dataset.mkMeasuring) return; // answered after mkStage
      const el = document.getElementById(refId(e.data.mkFind));
      if (!el) return;
      parent.postMessage({ mkFound: e.data.mkFind, top: el.getBoundingClientRect().top + scrollY }, postTarget());
      el.classList.remove("mk-hit"); void el.offsetWidth; el.classList.add("mk-hit");
    };
    addEventListener("message", onMsg);
    return () => {
      removeEventListener("storage", apply); dark.removeEventListener("change", apply); removeEventListener("message", onMsg);
      ro.disconnect(); mo.disconnect(); for (const ev of settled) removeEventListener(ev, trigger, true); cancelAnimationFrame(raf);
      kick.current = () => {};
    };
  }, [spec, f?.phone, locate]);
  useEffect(() => {
    // Once per document, also across hot updates and remounts: the runtime owns the loop (design D7).
    if (!runtime || !m || !f || paneWin.__mkRuntime) return;
    const rt = { ready: false };
    paneWin.__mkRuntime = rt;
    void import("./pane-runtime.ts").then(({ startPane }) => startPane({
      spec, fixtures: fixturesOf(m, f), script: f.script, clockAt: f.clockAt, loop: f.loop,
      driven: side === "current" || side === "proposed" ? drives(f, side) : false,
      step: step ? Number(step.slice(5)) : undefined,
      ready: () => { rt.ready = true; paneWin.__mkPaneHost?.ready(); },
      remount: () => paneWin.__mkPaneHost?.remount() ?? Promise.resolve(),
    })).catch((e) => {
      // A start that failed before ready (e.g. a bad `clockAt`) is not an installed runtime: a remount retries.
      if (!rt.ready && paneWin.__mkRuntime === rt) delete paneWin.__mkRuntime;
      console.error("[mock-site] pane %s failed to start:", spec, e);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (m && frameworkProblem(m.framework)) return <div className="mk-error">{frameworkProblem(m.framework)}</div>;
  if (!f || node === undefined) return <div className="mk-error">No such pane: {spec}</div>;
  if (!ready) return <div className="mk-pane-load">Loading pane…</div>;
  // Rings inside a step pane keep the side's base (`<id>/<n>/<side>/<ring>`). The boundary wraps the content only: the
  // runtime host (this component) stays mounted when the content throws.
  return (
    <RefBase.Provider value={spec.replace(/\/step-\d+$/, "")}>
      <Part refText={spec} label="Pane"><div className="mk-canvas" key={gen}><PaneContent f={f} node={node} /></div></Part>
    </RefBase.Provider>
  );
}

type Health = { completed: number; failed: number; error?: string };
type GateView = "playing" | "held" | "busy" | "stopped";
/** A pre-rendered first state of a scripted pane (`mock-thumbs`) for one concrete theme, current for its dependencies. */
type Thumb = { w: number; h: number; url: string };
type ThumbIndex = Record<string, Record<string, Thumb>>;
/** The shown mock's thumbnails and the concrete theme (System resolved) panes look up. */
const ThumbCtx = createContext<{ index: ThumbIndex; theme: string }>({ index: {}, theme: "" });
const thumbIndexes = new Map<string, Promise<ThumbIndex>>();
/**
 * One thumbnail index per mock and page (current-only: the server checked the recorded dependencies). A failing
 * request (500, no site route) is an empty index: panes fall back to the overlay without an image.
 */
function loadThumbIndex(m: M): Promise<ThumbIndex> {
  let p = thumbIndexes.get(m.id);
  if (!p) {
    const widths = encodeURIComponent(JSON.stringify(Object.fromEntries(thumbSpecs(m))));
    p = fetch(`${BASE}__mock/thumbs?mock=${encodeURIComponent(m.id)}&widths=${widths}`)
      .then((r) => { if (!r.ok) throw new Error(`thumbs ${r.status}`); return r.json(); })
      .then((d: { thumbs?: ThumbIndex }) => Object.fromEntries(Object.entries(d.thumbs ?? {}).map(([spec, byTheme]) => [spec, Object.fromEntries(Object.entries(byTheme).map(([t, x]) => [t, { ...x, url: `${BASE}${x.url}` }]))])))
      .catch(() => { if (thumbIndexes.get(m.id) === p) thumbIndexes.delete(m.id); return {}; });
    thumbIndexes.set(m.id, p);
  }
  return p;
}
/** Concrete theme id of a theme choice: System follows `prefers-color-scheme`. */
function concreteTheme(t: string): string {
  const th = THEMES.find((x) => x.id === t) ?? THEMES[0];
  return th.system ? (dark.matches ? th.system.dark : th.system.light) : th.id;
}
/** Fullscreen for `ref`: toggle + the zoom that fits a `w` x `h` box to the screen (null when not fullscreen). */
function useFullscreen(ref: { current: HTMLElement | null }, w: number, h: number): { zoom: number | null; toggle: () => void } {
  const [zoom, setZoom] = useState<number | null>(null);
  useEffect(() => {
    const on = () => setZoom(document.fullscreenElement && document.fullscreenElement === ref.current ? Math.min((innerWidth * 0.96) / w, (innerHeight - 72) / h) : null);
    on();
    document.addEventListener("fullscreenchange", on); addEventListener("resize", on);
    return () => { document.removeEventListener("fullscreenchange", on); removeEventListener("resize", on); };
  }, [ref, w, h]);
  const toggle = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void ref.current?.requestFullscreen?.(); };
  return { zoom, toggle };
}

/** Lazy pane documents mount one per idle slot, nearest first (design D6). */
const mountQueue = createMountQueue();
/** A lazy pane this close to the viewport counts as near. */
const NEAR_PX = 600;
/** Unload of each started pane by hold id: the held-pane cap evicts through it. On `window`, like the registry, so a module re-execution keeps it. */
const unloaders = ((window as { __mkUnloaders?: Map<string, () => void> }).__mkUnloaders ??= new Map());
let holdSeq = 0;
/** Pane `spec` holds the ring the address references (its mount goes first). */
const refTargets = (spec: string) => location.hash.slice(1).startsWith(`${spec}/`);
/** Distance of `el`'s centre from the viewport centre. */
const fromCentre = (el: Element | null) => { if (!el) return Infinity; const b = el.getBoundingClientRect(); return Math.abs(b.top + b.height / 2 - innerHeight / 2); };
/**
 * An isolated pane: same-origin iframe sized to its content; lazy panes mount when scrolled near, one per idle slot.
 * Scripted panes are play-gated: nothing loads until the ▶ overlay (or a step segment) is clicked; then the
 * script plays once. Leaving (scrolled off screen, tab hidden) HOLDS the pane: same document and step, no script
 * step, pane time stands still; it resumes when visible. At most 3 panes held out of view stay loaded: the longest
 * held unloads and its overlay says why. Opening another mock, or a hot update that changes the script, unloads it. The overlay shows the pane's pre-rendered first state (`mock-thumbs`,
 * current for its dependencies and the theme) at its final stage size: the stage height is known up front
 * (`mkStageH`: no measuring run), so Play never resizes anything. ⛶ shows the pane fullscreen, zoomed to fit.
 * Step bar: Play / Pause / Replay, one segment per step (ref id `r-<spec>/step-<k>`), `k/N <caption>`, the
 * failure text; after a failure Replay or a segment re-keys the iframe (a fresh document).
 * See change: redesign-settings-ux-and-onboarding (mock player), mock-player-step-controls (design D2, D4).
 */
function PaneFrame({ spec, phone = false, width, lazy = false, scripted: isScripted = false, scale, steps = [], sig = "" }: { spec: string; phone?: boolean; width?: number; lazy?: boolean; scripted?: boolean; scale?: number; /** Script step captions (step bar). */ steps?: string[]; /** `scriptSig` of the script: a change unloads a started pane. */ sig?: string }): ReactElement {
  const { index, theme } = useContext(ThumbCtx);
  const thumb = isScripted ? index[spec]?.[theme] ?? null : null;
  // Start at the thumbnail's height (else the last height seen this session, else 240): no blank flash, no jump.
  const key = `mk-h:${spec}`;
  const [h, setH] = useState(() => thumb?.h ?? (Number(readStore("session", key)) || 240));
  const [loaded, setLoaded] = useState(false);
  const [near, setNear] = useState(!lazy);
  const [health, setHealth] = useState<Health | null>(null);
  const [staged, setStaged] = useState(false);
  const stagedRef = useRef(false);
  const [gate, setGate] = useState<GateView>("playing");
  const [on, setOn] = useState(false);
  /** Unloaded by the held-pane cap: the overlay says so. */
  const [evicted, setEvicted] = useState(false);
  /** Held while away (`view` / `tab`), null while visible. */
  const holding = useRef<HoldKind | null>(null);
  const [holdId] = useState(() => `${spec}#${++holdSeq}`);
  const [at, setAt] = useState(0);
  /** Re-keys the iframe (fresh document) after a failed run. */
  const [epoch, setEpoch] = useState(0);
  /** Step bar click before the pane exists (or after a failure): sent once the new document reports ready. */
  const pendingSeek = useRef<number | null>(null);
  const live = !isScripted || on;
  const W = phone ? 375 : width ?? 640;
  // A current thumbnail knows the final stage height: use it until the pane is staged.
  useEffect(() => { if (thumb && !stagedRef.current) setH(thumb.h); }, [thumb]);
  const wrap = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  // A layout effect: a pane near at commit is known before anything (a reference navigation) can scroll the page.
  useLayoutEffect(() => {
    const el = wrap.current;
    if (near || !el) return;
    // Once near, a pane mounts in its idle slot (nearest first). A scripted pane loads nothing until Play (near only
    // shows its thumbnail): no slot needed.
    let cancel: (() => void) | null = null;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) cameNear(); }, { rootMargin: `${NEAR_PX}px 0px` });
    const cameNear = () => {
      io.disconnect();
      if (cancel) return;
      if (isScripted) setNear(true);
      else cancel = mountQueue.enqueue(() => fromCentre(wrap.current), () => setNear(true), refTargets(spec));
    };
    const b = el.getBoundingClientRect();
    if (b.bottom > -NEAR_PX && b.top < innerHeight + NEAR_PX) cameNear();
    else io.observe(el);
    return () => { io.disconnect(); cancel?.(); };
  }, [near, isScripted, spec]);
  useEffect(() => {
    const onPane = (ph: number) => {
      if (!isScripted) { setH(ph); setLoaded(true); writeStore("session", key, String(ph)); }
      else if (stagedRef.current) setH((p) => Math.max(p, ph)); // fallback growth only, never shrinks
    };
    const onStage = (st: number) => {
      const first = !stagedRef.current;
      stagedRef.current = true;
      setH((p) => (first ? st : Math.max(p, st)));
      setStaged(true); setLoaded(true); writeStore("session", key, String(st));
    };
    // (Re)loaded pane: its gate starts playing; the shell's view follows.
    const onReady = (w: Window) => {
      setGate("playing"); setAt(0);
      w.postMessage({ mkHidden: holding.current !== null }, postTarget()); // a pane loading while away starts held
      w.postMessage({ mkPause: false }, postTarget());
      if (pendingSeek.current !== null) { w.postMessage({ mkSeek: { to: pendingSeek.current } }, postTarget()); pendingSeek.current = null; }
    };
    // Pane -> shell messages, each keyed by this pane's spec.
    const handlers: Record<string, (d: Record<string, unknown>, w: Window) => void> = {
      mkPane: (d) => onPane(d.h as number),
      mkStage: (d) => { if (isScripted) onStage(d.h as number); },
      mkHealth: (d) => setHealth({ completed: d.completed as number, failed: d.failed as number, error: d.error as string | undefined }),
      mkGate: (d) => setGate(d.state as GateView),
      mkAt: (d) => setAt(d.k as number),
      mkReady: (_d, w) => onReady(w),
    };
    const onMsg = (e: MessageEvent) => {
      const w = frame.current?.contentWindow;
      if (!w || e.source !== w || !originOk(e)) return;
      for (const [k, fn] of Object.entries(handlers)) if (e.data?.[k] === spec) fn(e.data, w);
    };
    addEventListener("message", onMsg); return () => removeEventListener("message", onMsg);
  }, [spec, key, isScripted]);
  const send = (msg: object) => frame.current?.contentWindow?.postMessage(msg, postTarget());
  const unload = () => { setOn(false); setLoaded(false); setAt(0); setHealth(null); stagedRef.current = false; setStaged(false); };
  const start = () => { setEvicted(false); setNear(true); setOn(true); };
  useEffect(() => {
    unloaders.set(holdId, () => { unload(); setEvicted(true); });
    return () => { unloaders.delete(holdId); pageHeldRegistry().release(holdId); };
  }, [holdId]);
  // Not started (any more): nothing held.
  useEffect(() => { if (!on) { holding.current = null; pageHeldRegistry().release(holdId); } }, [on, holdId]);
  // Started scripted panes hold while away; the held-pane cap unloads the longest held one.
  useHoldWhenAway(wrap, isScripted && on, (kind) => {
    holding.current = kind;
    send({ mkHidden: true });
    const reg = pageHeldRegistry();
    reg.hold(holdId, kind, performance.now());
    for (let v = reg.evict(); v; v = reg.evict()) unloaders.get(v)?.();
  }, () => {
    holding.current = null;
    pageHeldRegistry().release(holdId);
    send({ mkHidden: false });
  });
  // A hot update that changed the script or fixtures: unload a started scripted pane (Play overlay, new step bar);
  // an unscripted pane loads a fresh document (its runtime installed the old fixtures).
  const sigSeen = useRef(sig);
  useEffect(() => {
    if (sigSeen.current === sig) return;
    sigSeen.current = sig;
    if (!isScripted) { setLoaded(false); setEpoch((x) => x + 1); } else if (on) unload();
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const N = steps.length;
  /** After a failure the gate drops every input: load a fresh document, then seek (j > 1) or play from step 1. */
  const restart = (j: number) => {
    pendingSeek.current = j > 1 ? j : null;
    setHealth(null); setAt(0); setLoaded(false); stagedRef.current = false; setStaged(false); setGate("playing");
    setEpoch((x) => x + 1);
  };
  const failed = on && gate === "stopped";
  const playPause = () => {
    if (!on) return start();
    if (failed) return restart(1);
    if (gate === "playing") send({ mkPause: true });
    else if (at >= N) send({ mkSeek: { to: 1, play: true } });
    else send({ mkPause: false });
  };
  const seek = (j: number) => {
    if (!on) { pendingSeek.current = j; start(); return; }
    if (failed) return restart(j);
    send({ mkSeek: { to: j } });
  };
  // Fullscreen drops the column scale: the pane lays out at its own size W x h and is zoomed to fit the screen.
  const fs = useFullscreen(wrap, W + 2, h + 2);
  const k = fs.zoom ? 1 : scale ?? 1;
  const bw = (W + 2) * k;
  const bh = (h + 2) * k;
  const src = `?pane=${encodeURIComponent(spec)}${isScripted ? `&mkOnce=1${thumb ? `&mkStageH=${thumb.h}` : ""}` : ""}`;
  const mkIframe = (style: CSSProperties) => (
    <iframe key={epoch} ref={frame} className={`mk-iso${phone ? " mk-phone" : ""}`} data-pane={spec} data-mk-stage={isScripted ? (staged ? "done" : "measuring") : undefined} title={spec} src={src} style={style} />
  );
  const shot = thumb && near ? { backgroundImage: `url(${thumb.url})` } : {};
  return (
    <div className={`mk-phone-wrap${fs.zoom ? " mk-fs" : ""}`} ref={wrap}>
      <div className="mk-fs-box" style={fs.zoom ? { zoom: fs.zoom } : undefined}>
        {scale !== undefined ? (
          // Locate: the page lays out at its own width; the shell scales the whole pane to the column (k <= 1).
          <div className="mk-scale" style={{ width: bw, height: bh }}>
            {near && live ? mkIframe({ width: W, height: h, maxWidth: "none", transform: `scale(${k})`, transformOrigin: "0 0" }) : null}
          </div>
        ) : near && live ? mkIframe({ width: W, height: h }) : null}
        {!live || (scale === undefined && !near) ? <div className="mk-iso-ph" style={{ width: bw, height: bh, ...(scale !== undefined ? { position: "absolute", inset: 0 } : {}), ...shot }} /> : null}
        {!live ? (
          <button type="button" className={`mk-play-ov${thumb ? " mk-play-thumb" : ""}${evicted ? " mk-play-evicted" : ""}`} data-mk-play={spec} aria-label="Play animation" onClick={start}>
            <span className="mk-play-row"><span className="mk-play-ic" aria-hidden>▶</span><span>Play</span></span>
            {evicted ? <span className="mk-play-why" data-mk-evicted>Unloaded while off screen to save memory. Starts from step 1.</span> : null}
          </button>
        ) : loaded ? null : thumb ? <div className="mk-phone-load mk-thumb-cover" style={shot} /> : <div className="mk-phone-load">{phone ? "Loading phone view…" : "Loading pane…"}</div>}
      </div>
      {isScripted ? (
        <div className="mk-health" data-pane-health={spec}>
          <button type="button" className="mk-btn mk-pp" onClick={playPause}>{on && gate === "playing" ? "Pause" : on && (failed || at >= N) ? "Replay" : "Play"}</button>
          <div className="mk-seek" role="group" aria-label="Steps">
            {steps.map((say, i) => (
              <button key={i} type="button" id={refId(`${spec}/step-${i + 1}`)} className={`mk-seg${i < at ? " done" : ""}${on && i === at ? " next" : ""}`}
                title={`${i + 1}. ${say}`} aria-label={`Play step ${i + 1}: ${say}`} onClick={() => seek(i + 1)} />
            ))}
          </div>
          <span className="mk-seek-cap">{at}/{N}{at > 0 ? ` ${steps[at - 1]}` : ""}</span>
          {health?.failed ? <span className="mk-health-err" title={health.error}>{health.error ?? `${health.failed} failed`}</span> : null}
          {document.fullscreenEnabled ? <button type="button" className="mk-btn mk-fs-btn" aria-label={fs.zoom ? "Exit fullscreen" : "Fullscreen"} title={fs.zoom ? "Exit fullscreen" : "Fullscreen"} onClick={fs.toggle}>⛶</button> : null}
        </div>
      ) : null}
    </div>
  );
}

/** A scripted pane measures for up to 15 s after it mounts; deep links wait this long for its stage. */
const STAGE_WAIT_MS = 20_000;
/** Scroll a ring inside a phone iframe into view (parent <-> iframe handshake); `signal` ends it without scrolling. */
function findInFrame(frame: HTMLIFrameElement, ref: string, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const start = Date.now();
    let t0 = 0; // the 3 s budget starts once a scripted pane's stage arrived
    let timer = 0;
    const done = (ok: boolean) => { clearInterval(timer); removeEventListener("message", on); signal.removeEventListener("abort", abort); resolve(ok); };
    const abort = () => done(false);
    signal.addEventListener("abort", abort);
    if (signal.aborted) return done(false);
    const on = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow || !originOk(e) || e.data?.mkFound !== ref) return;
      const b = frame.getBoundingClientRect();
      const k = frame.offsetWidth ? b.width / frame.offsetWidth : 1; // scaled Locate pane: pane px x k
      const top = b.top + scrollY + e.data.top * k;
      scrollTo({ top: Math.max(0, top - innerHeight / 2) });
      done(true);
    };
    addEventListener("message", on);
    const ask = () => {
      if (frame.dataset.mkStage === "measuring") { if (Date.now() - start > STAGE_WAIT_MS) done(false); return; }
      t0 ||= Date.now();
      if (Date.now() - t0 > 3000) return done(false);
      frame.contentWindow?.postMessage({ mkFind: ref }, postTarget());
    };
    ask(); timer = window.setInterval(ask, 150);
  });
}

/** k = min(1, column / page width), from the width available to `ref`'s element. */
function useFit(ref: { current: HTMLElement | null }, w: number): number {
  const [k, setK] = useState(1);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => { const cs = getComputedStyle(el); setK(Math.min(1, (el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) / (w + 2))); };
    fit();
    const ro = new ResizeObserver(fit); ro.observe(el);
    return () => ro.disconnect();
  }, [ref, w]);
  return k;
}
/**
 * The Locate frame: ONE animation per mock. Desktop and phone walks share one frame behind a
 * Desktop/Phone switch (one pane at a time); `#<id>/locate-phone` opens it on Phone.
 * The pane is play-gated like every scripted pane.
 */
function LocateView({ m }: { m: M }): ReactElement {
  const kinds = locateKinds(m);
  // The reference grammar decides the view, on load and on every hashchange: any `locate-phone` reference is Phone.
  const fromHash = (): LocateKind | null => {
    try {
      const r = parseRef(location.hash);
      return r.id === m.id && typeof r.frame === "string" && isLocate(r.frame) && kinds.includes(r.frame) ? r.frame : null;
    } catch { return null; }
  };
  const [k, setK] = useState<LocateKind>(() => fromHash() ?? "locate");
  // One listener for the component's life: a re-registering listener is removed while the event is still being dispatched (the shell's own handler re-renders first) and would miss it.
  const fromHashRef = useRef(fromHash);
  fromHashRef.current = fromHash;
  useEffect(() => { const on = () => { const h = fromHashRef.current(); if (h) setK(h); }; addEventListener("hashchange", on); return () => removeEventListener("hashchange", on); }, []);
  const side = `${m.id}/${k}/proposed`;
  const { w } = locateSize(m, k);
  const phone = k === "locate-phone";
  const fitRef = useRef<HTMLDivElement>(null);
  const scale = useFit(fitRef, phone ? 375 : w);
  return (
    <article id={refId(`${m.id}/locate`)} className="mk-frame mk-locate">
      {kinds.includes("locate-phone") ? <span id={refId(`${m.id}/locate-phone`)} aria-hidden /> : null}
      <div className="mk-fh">
        <RefLink to={`${m.id}/locate`} className="mk-fn">L</RefLink>
        <span className="mk-ft">Locate</span>
        {kinds.length > 1 ? (
          <span className="mk-theme" role="group" aria-label="Locate view">
            {kinds.map((x) => <button key={x} type="button" aria-pressed={k === x} onClick={() => setK(x)}>{x === "locate" ? "Desktop" : "Phone"}</button>)}
          </span>
        ) : null}
        <RefLink to={`${m.id}/${k}`} className="mk-ref">#{m.id}/{k}</RefLink>
      </div>
      <div className="mk-pair mk-locate-fit" ref={fitRef}>
        <div className="mk-pane" id={refId(side)}>
          <RefLink to={side} className="mk-lab mk-ok">{phone ? "Locate (phone)" : "Locate"}</RefLink>
          <PaneFrame key={k} spec={side} phone={phone} width={w} lazy scripted scale={scale} steps={(phone ? m.locate!.phone! : m.locate!).script.map((s) => s.say)} sig={scriptSig((phone ? m.locate!.phone! : m.locate!).script, (phone ? m.locate!.phone! : m.locate!).fixtures ?? m.fixtures)} />
        </div>
      </div>
    </article>
  );
}

/** Scripted panes of a mock with their layout width, for `mock-thumbs`: `[[spec, width], ...]`. */
const thumbSpecs = (m: M): [string, number][] => [
  ...locateKinds(m).map((k): [string, number] => [`${m.id}/${k}/proposed`, locateSize(m, k).w]),
  ...m.frames.flatMap((f, i) => (["current", "proposed"] as const).filter((sd) => drives(f, sd)).map((sd): [string, number] => [`${m.id}/${i + 1}/${sd}`, f.phone ? 375 : f.width ?? 640])),
];

export function Site(): ReactElement {
  return PANE ? <PaneDoc spec={PANE} /> : <Shell />;
}
function PaneDoc({ spec }: { spec: string }): ReactElement {
  const id = spec.split("/")[0];
  const c = useDerived().closed.find((x) => x.id === id);
  return c ? <ClosedEntry c={c} /> : <PaneOnly spec={spec} />;
}

/** First non-null `find()` result, re-checked on each DOM change under `.mk-main`; null after `ms` or on abort. */
function waitForEl<T>(find: () => T | null, ms: number, signal: AbortSignal): Promise<T | null> {
  return new Promise((resolve) => {
    const hit = signal.aborted ? null : find();
    if (hit || signal.aborted) return resolve(hit);
    const done = (v: T | null) => { mo.disconnect(); clearTimeout(t); signal.removeEventListener("abort", abort); resolve(v); };
    const abort = () => done(null);
    const mo = new MutationObserver(() => { const v = find(); if (v) done(v); });
    mo.observe(document.querySelector(".mk-main") ?? document.body, { childList: true, subtree: true });
    const t = setTimeout(() => done(null), ms);
    signal.addEventListener("abort", abort);
  });
}
/** A mock's section (or closed entry) rendered. */
const sectionOf = (id: string) => document.querySelector(`section.mk-change[data-mk-locate-checked="${CSS.escape(id)}"], [data-mk-closed="${CSS.escape(id)}"]`);
/** Reference navigation waits this long for the mock's section, then for a lazy pane's document. */
const SECTION_WAIT_MS = 10_000;
const FRAME_WAIT_MS = 3000;
/**
 * Scroll to the deepest existing part of reference `hash` (ring > side > frame; a ring inside an isolated non-scripted
 * pane via the iframe handshake), once. Bounded: it ends when the target is reached, a budget runs out or `signal`
 * aborts (the reviewer moved the page). A page reference scrolls to the top. A reference never starts a scripted pane.
 * See change: fix-mock-site-stability (design D5).
 */
async function navigate(hash: string, signal: AbortSignal): Promise<void> {
  const parts = hash.split("/");
  if (parts.length === 1) { if (hash) scrollTo(0, 0); return; }
  if (!(await waitForEl(() => sectionOf(parts[0]), SECTION_WAIT_MS, signal))) return;
  // First paint first: panes in view at load report near (and queue their mount) before the page moves.
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  if (signal.aborted) return;
  const hit = (el: Element) => { el.classList.remove("mk-hit"); void (el as HTMLElement).offsetWidth; el.classList.add("mk-hit"); };
  for (let k = parts.length; k > 1; k--) {
    const el = document.getElementById(refId(parts.slice(0, k).join("/")));
    if (!el) continue;
    if (k < parts.length && parts.length === 4 && el.querySelector(".mk-iso-ph, iframe.mk-iso") && !el.querySelector("[data-mk-play]")) {
      el.scrollIntoView({ block: "center" }); // brings the lazy pane near (its mount goes first)
      const frame = await waitForEl(() => el.querySelector<HTMLIFrameElement>("iframe.mk-iso"), FRAME_WAIT_MS, signal);
      if (signal.aborted) return;
      if (frame && (await findInFrame(frame, parts.join("/"), signal))) return;
      if (signal.aborted) return;
    }
    el.scrollIntoView({ block: "center" });
    hit(el);
    return;
  }
}
/** Trusted reviewer input that moves the page (also forwarded by panes as `mkInput`): ends a navigation or a restore. */
const MOVE_INPUTS = ["wheel", "touchmove", "keydown", "pointerdown"] as const;
function onReviewerMove(fn: () => void): () => void {
  const own = (e: Event) => { if (e.isTrusted) fn(); };
  const fromPane = (e: MessageEvent) => { if (e.data?.mkInput && originOk(e) && fromChildFrame(e.source)) fn(); };
  for (const ev of MOVE_INPUTS) addEventListener(ev, own, { passive: true, capture: true });
  addEventListener("message", fromPane);
  return () => { for (const ev of MOVE_INPUTS) removeEventListener(ev, own, { capture: true }); removeEventListener("message", fromPane); };
}

type DecisionsReply = { decisions: Record<string, Decision>; warnings: string[]; errors: string[] };
/** Missing fixtures reported by panes: mock id -> "METHOD path" -> pane specs. */
type Missing = Record<string, Record<string, string[]>>;

function Shell(): ReactElement {
  const { all, closed, locateProblems: locProblems, problems: mockProblems } = useDerived();
  const { version } = useMocks();
  const [q, setQ] = useState("");
  const [hash, setHash] = useState(() => location.hash.slice(1));
  // Place restore (design D4): a record for this href and the mock this load shows, read once on boot.
  const [restoreTo] = useState(() => {
    if (isOpaque()) return null;
    const hid0 = location.hash.slice(1).split("/")[0];
    const shown0 = closed.some((c) => c.id === hid0) ? undefined : (all.find((m) => m.id === hid0) ?? all[0])?.id;
    const y = restoreY(parsePlace(readStore("session", PLACE_KEY)), location.href, shown0, Date.now());
    return y === null ? null : { mock: shown0!, y };
  });
  const [theme, setTheme] = useState(storedTheme);
  const [rings, setRings] = useState(storedRings);
  const [state, setState] = useState<DecisionsReply>({ decisions: {}, warnings: [], errors: [] });
  const [missing, setMissing] = useState<Missing>({});
  const [showClosed, setShowClosed] = useState(false);

  const load = () => { void fetch(`${BASE}__mock/decisions`).then((r) => r.json()).then(setState).catch(() => {}); };
  // On load and on every mock-set update (a decision arrives as one): decisions, and the thumbnail indexes refetched
  // (the shown index stays until its replacement arrives, so no section unmounts).
  const [thumbGen, setThumbGen] = useState(0);
  const firstVersion = useRef(version);
  useEffect(() => {
    load();
    if (version === firstVersion.current) return;
    thumbIndexes.clear();
    setThumbGen((g) => g + 1);
  }, [version]);
  // Nothing is evicted while a pane is fullscreen.
  useEffect(() => {
    const on = () => pageHeldRegistry().setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on); return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  useEffect(() => { const on = () => setHash(location.hash.slice(1)); addEventListener("hashchange", on); return () => removeEventListener("hashchange", on); }, []);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (!originOk(e) || !fromChildFrame(e.source) || typeof e.data?.mkMissing !== "string") return;
      const spec: string = e.data.mkMissing;
      const [id] = spec.split("/");
      const what = `${String(e.data.method)} ${String(e.data.path)}`;
      setMissing((cur) => {
        const specs = cur[id]?.[what] ?? [];
        return specs.includes(spec) ? cur : { ...cur, [id]: { ...cur[id], [what]: [...specs, spec] } };
      });
    };
    addEventListener("message", on); return () => removeEventListener("message", on);
  }, []);
  const [isDark, setIsDark] = useState(dark.matches);
  useEffect(() => {
    applyTheme(theme); writeStore("local", "mk-theme", theme);
    const on = () => { applyTheme(theme); setIsDark(dark.matches); }; dark.addEventListener("change", on); return () => dark.removeEventListener("change", on);
  }, [theme]);
  // The concrete theme (System resolved through prefers-color-scheme) picks each pane's thumbnail.
  const concrete = useMemo(() => concreteTheme(theme), [theme, isDark]); // eslint-disable-line react-hooks/exhaustive-deps
  const [thumbs, setThumbs] = useState<Record<string, ThumbIndex>>({});
  useEffect(() => { applyRings(rings); writeStore("local", "mk-rings", rings ? "on" : "off"); }, [rings]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === "/" && document.activeElement?.id !== "mk-q") { e.preventDefault(); document.getElementById("mk-q")?.focus(); } };
    addEventListener("keydown", on); return () => removeEventListener("keydown", on);
  }, []);

  const decOf = (m: M): Decision | undefined => state.decisions[m.id];
  // `all` holds only open mocks (the snapshot is the authority); a stale decisions reply never hides a reopened one.
  const statusOf = (_m: M): Status => "open";

  const listed = all.filter((m) => showClosed || statusOf(m) === "open");
  const [hid] = hash.split("/");
  // A reference to a closed mock opens its closed entry, never another mock. A shown mock that disappears falls
  // back to the first listed one; the address keeps its reference, so a moved mock is selected again.
  const closedSel = q.trim() ? undefined : closed.find((c) => c.id === hid);
  const selected = closedSel ? undefined : all.find((m) => m.id === hid) ?? listed[0];
  const selectedRef = useRef(selected?.id);
  selectedRef.current = selected?.id;
  // Default pin (design D4): no reference in the address -> record the shown mock's, without a history entry and
  // without navigating, so a newer mock never switches the view.
  const pinned = useRef<string | null>(null);
  useEffect(() => {
    const pin = pinHash(hash, selected?.id, isOpaque());
    if (!pin) return;
    history.replaceState(history.state, "", pin);
    pinned.current = pin.slice(1);
    setHash(pin.slice(1));
  }, [hash, selected?.id]);
  // Save the place on leave / before a forced reload (shell only, per tab).
  useEffect(() => {
    if (isOpaque()) return;
    const save = () => {
      const mock = selectedRef.current;
      if (mock) writeStore("session", PLACE_KEY, JSON.stringify({ href: location.href, mock, y: scrollY, at: Date.now() }));
    };
    addEventListener("pagehide", save);
    import.meta.hot?.on("vite:beforeFullReload", save);
    return () => removeEventListener("pagehide", save);
  }, []);
  // Restore once the shown section rendered; the reference navigation is skipped for that load.
  useEffect(() => {
    if (!restoreTo) return;
    history.scrollRestoration = "manual";
    writeStore("session", PLACE_KEY, "");
    const ac = new AbortController();
    const offMove = onReviewerMove(() => ac.abort());
    let ro: ResizeObserver | null = null;
    void waitForEl(() => sectionOf(restoreTo.mock), SECTION_WAIT_MS, ac.signal).then((sec) => {
      if (!sec) return offMove();
      // Until reached: re-apply while the page still grows to the saved position (late panes), bounded to 3 s.
      const end = () => { ro?.disconnect(); ro = null; offMove(); };
      const apply = () => {
        if (ac.signal.aborted) return end();
        scrollTo(0, restoreTo.y);
        if (Math.abs(scrollY - restoreTo.y) <= 1) end();
      };
      ro = new ResizeObserver(apply);
      ro.observe(document.body);
      apply();
      setTimeout(end, 3000);
    });
    return () => { ac.abort(); ro?.disconnect(); offMove(); };
  }, [restoreTo]);
  // Reference navigation (design D5): on a real navigation only (deps [hash]), ended by the reviewer moving the page.
  const skipNav = useRef(!!restoreTo);
  useEffect(() => {
    if (skipNav.current) { skipNav.current = false; return; }
    if (pinned.current === hash) { pinned.current = null; return; }
    const ac = new AbortController();
    const offMove = onReviewerMove(() => ac.abort());
    void navigate(hash, ac.signal).finally(offMove);
    return () => { ac.abort(); offMove(); };
  }, [hash]);

  const hits = useMemo(() => (q.trim() ? listed.map((m) => ({ m, locate: !!m.locate && matches(locateText(m), q), frames: m.frames.map((f, i) => ({ f, i })).filter(({ f }) => matches(frameText(m, f), q)) })).filter((h) => h.frames.length || h.locate) : []), [q, listed]);
  const wanted = q.trim() ? hits : selected ? [{ m: selected, locate: true, frames: selected.frames.map((f, i) => ({ f, i })) }] : [];
  // A mock section renders only once its thumbnail index is here (first paint has final heights); a mock without
  // scripted panes needs none. A section that painted once stays (latched): an update never unmounts it.
  const requested = useRef(new Map<string, number>());
  useEffect(() => {
    for (const { m } of wanted) {
      if (!thumbSpecs(m).length || requested.current.get(m.id) === thumbGen) continue;
      requested.current.set(m.id, thumbGen);
      const gen = thumbGen;
      void loadThumbIndex(m).then((ix) => { if (requested.current.get(m.id) === gen) setThumbs((t) => ({ ...t, [m.id]: ix })); });
    }
  });
  const painted = useRef(new Set<string>());
  const shown = wanted.filter(({ m }) => !thumbSpecs(m).length || thumbs[m.id] || painted.current.has(m.id));
  for (const { m } of shown) painted.current.add(m.id);
  /** A scripted pane without a current thumbnail (for the shown theme) keeps its plain overlay: say so. */
  const thumbProblems = shown.flatMap(({ m }) => thumbSpecs(m).filter(([spec]) => !thumbs[m.id]?.[spec]?.[concrete]).map(([spec]) => `NO THUMBNAIL ${spec}`));
  const categories = [...new Set(listed.map((m) => m.category))];
  const problems = [...mockProblems, ...thumbProblems, ...state.warnings];
  const locMarks = (m: M) => (locProblems.get(m.id) ?? []).map((p) => <span key={p} className="mk-loc-bad">{p}</span>);
  const reducedMotion = useReducedMotion();

  return (
    <div className="mk-site" data-mk-mocks={version}>
      <aside className="mk-side">
        <div className="mk-brand">{MOCK_CONFIG.title}</div>
        <input id="mk-q" className="mk-q" type="search" placeholder="Search... (/)" aria-label="Search mocks" value={q}
          onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setQ(""); }} />
        {categories.map((c) => (
          <div key={c}>
            <div className="mk-sec">{c}</div>
            {listed.filter((m) => m.category === c).map((m) => (
              <a key={m.id} href={`#${m.id}`} className={`mk-item${m.id === selected?.id && !q.trim() ? " on" : ""}`} onClick={() => setQ("")}>
                <span className="mk-it">{m.title}</span>
                <span className="mk-im">{m.id.slice(0, 10)} - {m.frames.length} frames - <span className={`mk-pill mk-${statusOf(m)}`}><span className="d" />{statusOf(m)}</span>{locMarks(m)}</span>
              </a>
            ))}
          </div>
        ))}
        {showClosed && closed.length ? (
          <div>
            <div className="mk-sec">Closed</div>
            {closed.map((c) => (
              <a key={c.id} href={`#${c.id}`} className={`mk-item mk-closed-row${c.id === closedSel?.id ? " on" : ""}`} data-mk-closed-row={c.id} onClick={() => setQ("")}>
                <span className="mk-it">{c.id}</span>
                <span className="mk-im"><span className={`mk-pill mk-${c.status}`}><span className="d" />{c.status}</span>{c.note ? ` ${c.note}` : ""}</span>
              </a>
            ))}
          </div>
        ) : null}
        <label className="mk-closed"><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Show accepted / rejected</label>
        {problems.length ? <ul className="mk-problems" aria-label="Mock problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul> : null}
      </aside>
      <main className="mk-main">
        <div className="mk-bar">
          <span className="mk-sp" />
          <label className="mk-rings-sw"><input type="checkbox" checked={rings} onChange={(e) => setRings(e.target.checked)} /> Highlights</label>
          <span className="mk-theme">
            {THEMES.map((t) => (
              <button key={t.id} type="button" aria-pressed={theme === t.id} onClick={() => setTheme(t.id)}>{t.label}</button>
            ))}
          </span>
        </div>
        {isOpaque() ? (
          <p role="status" className="mk-opaque" data-testid="mk-opaque-note">
            Storage unavailable in this preview: pane-height memory, find-in-frame, highlight sync between tabs and scroll restore after reload are off. Highlights still toggles for this page.
          </p>
        ) : null}
        {all.length === 0 && closed.length === 0 ? (
          <div className="mk-empty mk-none"><b>No mocks yet</b><p>Create <code>mockups/&lt;yyyy-mm-dd-slug&gt;/mock.tsx</code> (or <code>openspec/changes/&lt;change&gt;/mockups/&lt;id&gt;/mock.tsx</code>).</p></div>
        ) : closedSel ? <ClosedEntry c={closedSel} /> : shown.length === 0 ? <p className="mk-empty">{q.trim() ? "No match." : "Nothing open. All mocks are decided."}</p> : null}
        {shown.map(({ m, locate, frames }) => (
          <Part key={m.id} refText={m.id} label="Mock">
          <section className="mk-change" data-mk-locate-checked={m.id} data-mk-locate-problems={(locProblems.get(m.id) ?? []).join(",")}
            data-mk-iso-panes={isoPanes(m).join(" ")} data-mk-thumbs={JSON.stringify(thumbSpecs(m))} data-mk-themes={JSON.stringify(THEMES.filter((t) => !t.system).map((t) => t.id))}
            data-mk-panes={[...locateKinds(m).map((k) => `${m.id}/${k}/proposed`), ...m.frames.flatMap((f, i) => (["current", "proposed"] as const).filter((sd) => drives(f, sd)).map((sd) => `${m.id}/${i + 1}/${sd}`))].join(" ")}>
            <header className={`mk-ch mk-st-${statusOf(m)}`}>
              <div>
                <h1>{m.title} <RefLink to={m.id} className="mk-ref">#{m.id}</RefLink>{locMarks(m)}</h1>
                <div className="mk-meta">{m.id.slice(0, 10)} - {m.category}{m.change ? <> - <code>{m.change}</code></> : null} - {m.frames.length} frames - <span className={`mk-pill mk-${statusOf(m)}`}><span className="d" />{statusOf(m)}</span>{decOf(m) ? <span className="mk-by"> by {decOf(m)!.by}</span> : null}</div>
                {decOf(m)?.note ? <p className="mk-note">{decOf(m)!.note}</p> : null}
              </div>
            </header>
            {missing[m.id] ? (
              <section className="mk-missing" aria-label="Missing fixtures">
                <b>Missing fixtures</b>
                <ul>{Object.entries(missing[m.id]).map(([what, specs]) => (
                  <li key={what}><code>{what}</code> {specs.map((s) => <RefLink key={s} to={s} className="mk-ref">#{s}</RefLink>)}</li>
                ))}</ul>
              </section>
            ) : null}
            {frameworkProblem(m.framework) ? <div className="mk-error">{frameworkProblem(m.framework)}</div> : <ThumbCtx.Provider value={{ index: thumbs[m.id] ?? {}, theme: concrete }}>
              {locate && m.locate ? <Part refText={`${m.id}/locate`} label="Locate"><LocateView m={m} /></Part> : null}
              {!q.trim() ? <Part refText={m.id} label="Overview"><Overview m={m} /></Part> : null}
              {frames.map(({ f, i }) => <Part key={i} refText={`${m.id}/${i + 1}`} label={`Frame ${i + 1}`}><FrameView m={m} f={f} i={i} reducedMotion={reducedMotion} /></Part>)}
            </ThumbCtx.Provider>}
          </section>
          </Part>
        ))}
      </main>
    </div>
  );
}
