// Live mock: the new visible parts of fix-mock-site-stability, drawn with the mock site's own
// shell classes (`mk-*`) and tokens (`--mk-*`) so panes look like the real shell.
// 1. a frame whose component throws: today the whole page blanks; proposed an in-place error panel.
// 2. the error panel itself: error state, then the next save renders the frame again.
// 3. an isolated pane whose content throws: the panel sits inside the pane, the step bar stays.
// 4. a held pane evicted by the held-pane limit: Play overlay with a one-line reason.
// See change: fix-mock-site-stability (design D2, D3).

import { Fix, Issue, type Mock } from "mock-site/kit";
import type { CSSProperties, ReactNode } from "react";

const ID = "2026-12-16-addons-queue-indicator";
const MSG = "TypeError: Cannot read properties of undefined (reading 'queued')\n    at QueueSummary (PackageBrowser.tsx:212:31)";

const panelBox: CSSProperties = {
  display: "flex", flexDirection: "column", gap: 8, padding: 14, borderRadius: 10,
  border: "1px solid var(--mk-bad)", background: "color-mix(in srgb, var(--mk-bad) 6%, var(--mk-panel))",
  color: "var(--mk-fg)", font: "13px/1.45 system-ui",
};
const mono: CSSProperties = {
  margin: 0, padding: "8px 10px", borderRadius: 6, background: "var(--mk-page)", border: "1px solid var(--mk-line-2)",
  font: "12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace", whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: 92, overflow: "auto",
};

/** Proposed error panel: what failed, where, the message, what happens next, Retry. */
function ErrorPanel({ where, refText }: { where: string; refText: string }): ReactNode {
  return (
    <div role="alert" style={panelBox} data-testid="part-error">
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <b style={{ color: "var(--mk-bad-text, var(--mk-bad))" }}>{where} failed to render</b>
        <code style={{ fontSize: 12, color: "var(--mk-muted)" }}>#{refText}</code>
      </div>
      <pre style={mono}>{MSG}</pre>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <button type="button" className="mk-btn" data-testid="part-retry">Retry</button>
        <span style={{ color: "var(--mk-muted)", fontSize: 12.5 }}>Rest of the page still works. Saving a fix re-renders this part.</span>
      </div>
    </div>
  );
}

/** A frame header + body as the shell draws it. */
function FrameBlock({ n, title, children }: { n: number; title: string; children: ReactNode }): ReactNode {
  return (
    <article className="mk-frame" style={{ marginTop: 14 }}>
      <div className="mk-fh"><span className="mk-fn">{n}</span><span className="mk-ft">{title}</span><span className="mk-ref">#{ID}/{n}</span></div>
      {children}
    </article>
  );
}
const Filler = ({ h, label }: { h: number; label: string }): ReactNode => (
  <div className="mk-canvas" style={{ height: h, display: "grid", placeItems: "center", color: "var(--mk-muted)", fontSize: 12.5 }}>{label}</div>
);

/** The mock page column (header + frames) in the shell's main area. */
function PageColumn({ frame2 }: { frame2: ReactNode }): ReactNode {
  return (
    <div style={{ padding: "0 4px 8px" }}>
      <header className="mk-ch"><div><h1 style={{ fontSize: 18, margin: "4px 0" }}>Add-ons - queue + reload indicator</h1><div className="mk-meta">{ID.slice(0, 10)} - Settings - 3 frames</div></div></header>
      <FrameBlock n={1} title="Queue summary"><Filler h={70} label="frame 1 renders" /></FrameBlock>
      <FrameBlock n={2} title="Reload notice">{frame2}</FrameBlock>
      <FrameBlock n={3} title="Needs attention tab"><Filler h={70} label="frame 3 renders" /></FrameBlock>
    </div>
  );
}

/** Pane box with its step bar, as the shell draws a started scripted pane. */
function PaneWithBar({ children, at, n, cap }: { children: ReactNode; at: number; n: number; cap: string }): ReactNode {
  return (
    <div style={{ width: 560 }}>
      <div style={{ position: "relative", minHeight: 210, border: "1px solid var(--mk-line-2)", borderRadius: 12, background: "var(--mk-panel)", padding: 12 }}>{children}</div>
      <div className="mk-health">
        <button type="button" className="mk-btn mk-pp">Replay</button>
        <div className="mk-seek" role="group" aria-label="Steps">{Array.from({ length: n }, (_, i) => <span key={i} className={`mk-seg${i < at ? " done" : ""}`} />)}</div>
        <span className="mk-seek-cap">{at}/{n} {cap}</span>
      </div>
    </div>
  );
}

/** Play overlay over a placeholder, optionally with the eviction reason. */
function Overlay({ reason }: { reason?: ReactNode }): ReactNode {
  return (
    <div style={{ position: "relative", height: 210 }}>
      <div className="mk-iso-ph" style={{ position: "absolute", inset: 0 }} />
      <button type="button" className="mk-play-ov" aria-label="Play animation" style={{ flexDirection: "column", gap: 8 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 10 }}><span className="mk-play-ic" aria-hidden>▶</span><span>Play</span></span>
        {reason}
      </button>
    </div>
  );
}

/** Locate page: the mock site shell (sidebar + main) with the failing frame. */
function SitePage(): ReactNode {
  return (
    <div className="mk-site" style={{ height: 600, overflow: "hidden" }}>
      <aside className="mk-side" style={{ height: 600, position: "static" }}>
        <div className="mk-brand">Dashboard mocks</div>
        <div className="mk-sec">Settings</div>
        <a className="mk-item" data-testid="loc-addons" href="#loc"><span className="mk-it">Add-ons - queue + reload indicator</span><span className="mk-im">{ID.slice(0, 10)} - 3 frames</span></a>
        <a className="mk-item" href="#loc"><span className="mk-it">Sessions settings - memory</span><span className="mk-im">2026-12-15 - 3 frames</span></a>
      </aside>
      <main className="mk-main" style={{ overflow: "hidden" }}>
        <PageColumn frame2={<ErrorPanel where="Frame 2" refText={`${ID}/2`} />} />
      </main>
    </div>
  );
}

const mock: Mock = {
  title: "Mock site - errors stay in place, evicted panes say why",
  category: "Mock site",
  change: "fix-mock-site-stability",
  locate: {
    page: <SitePage />,
    width: 1100,
    height: 600,
    script: [
      { say: "Open the mock under review", act: "click", target: "loc-addons" },
      { say: "Frame 2 throws: only it shows the error", act: "spot", target: "part-error" },
    ],
  },
  frames: [
    {
      title: "Frame throws - whole page",
      why: "One throwing component blanked the page and reset scroll to 0; now only that frame fails.",
      width: 620,
      current: (
        <Issue n={1} tip="Whole page blanks, scroll resets to 0" block>
          <div style={{ height: 380, display: "grid", placeItems: "center", color: "var(--mk-muted)", fontSize: 12.5 }}>(empty page)</div>
        </Issue>
      ),
      proposed: (
        <PageColumn frame2={<Fix n={1} tip="Only frame 2 fails; page and scroll stay" block><ErrorPanel where="Frame 2" refText={`${ID}/2`} /></Fix>} />
      ),
    },
    {
      title: "Error panel - error, then fixed by the next save",
      why: "Says what failed and where, keeps the message readable, and tells the reviewer a save re-renders it.",
      width: 560,
      steps: [
        { label: "Error", proposed: <Fix n={2} tip="Part, #ref, message, Retry" block><ErrorPanel where="Frame 2" refText={`${ID}/2`} /></Fix> },
        { label: "After the next save", proposed: <Filler h={150} label="frame 2 renders again, no page reload" /> },
      ],
    },
    {
      title: "Pane document throws",
      why: "An isolated pane's content fails inside its own frame; the step bar and the shell stay usable.",
      width: 600,
      proposed: (
        <PaneWithBar at={2} n={5} cap="Open the queue">
          <Fix n={3} tip="Error stays inside the pane" block><ErrorPanel where="Pane" refText={`${ID}/2/proposed`} /></Fix>
        </PaneWithBar>
      ),
    },
    {
      title: "Held pane unloaded by the limit",
      why: "Progress loss is no longer silent: the overlay says the pane was unloaded and restarts from step 1.",
      width: 600,
      current: (
        <PaneWithBar at={0} n={5} cap="">
          <Issue n={4} tip="Unloaded on any scroll, no reason" block><Overlay /></Issue>
        </PaneWithBar>
      ),
      proposed: (
        <PaneWithBar at={0} n={5} cap="">
          <Fix n={4} tip="Says why it unloaded and what's next" block>
            <Overlay reason={<span style={{ fontSize: 12.5, color: "var(--mk-muted)", fontWeight: 500 }}>Unloaded while off screen to save memory. Starts from step 1.</span>} />
          </Fix>
        </PaneWithBar>
      ),
    },
  ],
};

export default mock;
