// Settings window, a little bigger (2026-12-09): size the window from the viewport instead of a fixed 1040 x 760.
// Current = today's frame: RouteBackedOverlay frame="window" -> max-w-[1040px] h-[88vh] max-h-[760px], page column 760 px.
// Proposed (D) = width min(1360px, max(85vw, 1040px)) within the 16 px side gaps (never smaller than today; floor
// added in doubt review), height min(88vh, 900px), page column 880 px.
// Both panes render the REAL SettingsPanel (via @locate/settings-page.tsx) over the real dashboard (DashboardPage).
// The Dialog frame is replicated with Dialog.tsx's panel classes because Dialog portals to <body> (fixed), which
// would escape the frame; vw/vh are computed from the frame size so each frame behaves like a browser window.
import { DashboardPage, locateSession } from "@locate/dashboard-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsPage } from "@locate/settings-page.tsx";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";

const fixtures = (): Fixtures => ({ http: {}, har });
const CWD = "/Users/me/Projects/pi-agent-dashboard";
const SESSIONS = [
  locateSession("s-1", "Settings polish fixes", CWD, { status: "streaming" }),
  locateSession("s-2", "Docs: onboarding copy", CWD),
  locateSession("s-3", "Release notes", "/Users/me/Projects/pi-skills"),
];

type Size = "current" | "proposed";
/** Window size for a viewport: Current = the shipped caps; Proposed = viewport-relative with a cap. */
function windowSize(size: Size, vw: number, vh: number) {
  return size === "current"
    ? { w: Math.min(vw - 32, 1040), h: Math.min(0.88 * vh, 760), col: 760 }
    : { w: Math.min(vw - 32, Math.min(1360, Math.max(0.85 * vw, 1040))), h: Math.min(0.88 * vh, 900), col: 880 };
}

/** Mock-only: widen SettingsPanel's page column (max-w-[760px]) to the proposed width. */
const COLUMN_CSS = '[data-mock-col="880"] [data-testid="settings-content"] .max-w-\\[760px\\] { max-width: 880px; }';

/** The browser window: the real dashboard, dimmed, with the real Settings panel in a centred window. */
function Window({ vw, vh, size, page }: { vw: number; vh: number; size: Size; page: string }) {
  const s = windowSize(size, vw, vh);
  return (
    <div style={{ width: vw, height: vh }} className="relative overflow-hidden" data-mock-col={s.col}>
      <style>{COLUMN_CSS}</style>
      <div className="absolute inset-0" aria-hidden>
        <DashboardPage sessions={SESSIONS} open="s-1" part={<div className="p-6 text-[13px] text-[var(--text-secondary)]">Chat…</div>} />
      </div>
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="absolute inset-0 bg-[var(--bg-overlay)]" />
        <div
          style={{ width: s.w, height: s.h }}
          className="relative flex min-h-0 flex-col overflow-hidden rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] shadow-xl"
          data-testid="settings-window"
        >
          <SettingsPage page={page} />
        </div>
      </div>
    </div>
  );
}

const pct = (a: number, b: number) => `${Math.round((a / b) * 100)}%`;
function label(size: Size, vw: number, vh: number) {
  const s = windowSize(size, vw, vh);
  return `${Math.round(s.w)} x ${Math.round(s.h)} (${pct(s.w, vw)} x ${pct(s.h, vh)} of the window), page column ${s.col} px`;
}

const WHY = "Settings takes the same share of the screen on every display: 85% of the width and 88% of the height, up to 1360 x 900, and never smaller than today's 1040 px window. The page column grows from 760 to 880 px.";

const frame = (vw: number, vh: number, n: number, page: string) => ({
  title: `${vw} x ${vh} window - ${page}`,
  width: vw,
  fixtures,
  why: WHY,
  current: (
    <Issue n={n} tip={`Today: ${label("current", vw, vh)}`} block>
      <Window vw={vw} vh={vh} size="current" page={page} />
    </Issue>
  ),
  proposed: (
    <Fix n={n} tip={`Proposed: ${label("proposed", vw, vh)}`} block>
      <Window vw={vw} vh={vh} size="proposed" page={page} />
    </Fix>
  ),
});

/** Every rail entry (pages/registry.ts, rail order), so each page is checked at the new size. */
const PAGES: ReadonlyArray<[id: string, label: string]> = [
  ["providers", "Providers"], ["default-model", "Default model & roles"], ["model-proxy", "Model proxy"],
  ["add-ons", "Add-ons"], ["library", "Library"], ["services", "Services"], ["openspec", "OpenSpec"],
  ["appearance", "Appearance"], ["chat", "Chat"], ["session-cards", "Session cards"], ["sessions", "Sessions"],
  ["agent-instructions", "Agent instructions"],
  ["security-overview", "Overview"], ["remote-access", "Remote access"], ["devices", "Devices"],
  ["folder-access", "Folder access"], ["secrets", "Secrets"],
  ["pi", "pi"], ["server", "Server"], ["other-dashboards", "Other dashboards"], ["developer", "Developer"],
];

/** The page is open (rail entry current, no skeleton) and nothing in the window sticks out past its right edge
 *  (spec: "Every Settings page fits the window"). */
const fits = (id: string) => (d: Document) => {
  const w = d.querySelector('[data-testid="settings-window"]');
  if (!w || d.querySelector(`[data-testid="nav-${id}"]`)?.getAttribute("aria-current") !== "page") return false;
  if (w.querySelector('[data-testid="settings-page-skeleton"]')) return false;
  const right = w.getBoundingClientRect().right + 1;
  return [...w.querySelectorAll("*")].every((el) => {
    const b = el.getBoundingClientRect();
    return b.width === 0 || b.right <= right;
  });
};

/** One scripted frame that walks the whole rail on both sides (scripted panes load only on Play). */
const everyPage = {
  title: "Every rail page - 1920 x 1080 window",
  width: 1920,
  fixtures,
  why: `${WHY} Each step opens one rail page and checks it fits the window.`,
  side: "both" as const,
  current: <Window vw={1920} vh={1080} size="current" page="providers" />,
  proposed: <Window vw={1920} vh={1080} size="proposed" page="providers" />,
  script: PAGES.map(([id, label]) => ({ say: label, target: `nav-${id}`, act: "click" as const, timeout: 8000, expect: fits(id) })),
};

const mock: Mock = {
  title: "Settings window - a little bigger, sized from the viewport",
  category: "Settings",
  change: "settings-window-viewport-size",
  locate: {
    page: <Window vw={1440} vh={900} size="current" page="chat" />,
    fixtures,
    width: 1440,
    height: 900,
    script: [{ say: "Settings, open over the dashboard", target: '[data-testid="settings-window"]', act: "spot" }],
  },
  frames: [
    frame(1440, 900, 1, "chat"),
    frame(1920, 1080, 2, "chat"),
    frame(2560, 1440, 3, "chat"),
    everyPage,
    frame(1024, 768, 5, "chat"),
  ],
};
export default mock;
