// DECISION: how the context ring shows WHAT is in the context (tools, project files, skills, system prompt, messages).
//  - Current  = shipped `ContextRing` (desktop: passive role="meter" + native tooltip) / `ContextRingButton` (phone: one-line popover).
//  - Proposed = the ring is a button -> breakdown popover (usage line, 8px stacked bar, category rows, Details) -> Details panel.
//  Details is a VARIANT decision: A = modal dialog (~720px), B = right drawer (~420px, chat stays visible).
//  Phone: popover -> full-screen sheet. States: no breakdown yet / over window.
// Phone pages are wrapped in `MobileProvider` (the shared Locate page does not provide it, so the header would render its desktop layout).
// Real parts: `SessionHeader`, sidebar, `SessionCard`s (via the shared dashboard Locate page `DashboardPage`), `ContextRing`,
// `ContextRingButton`. New (mock-only, proposed): `BreakdownRing`, `PopoverBody`, `DetailsContent` in `breakdown.tsx`.
// The popover / dialog / drawer / sheet are drawn inside the pane (the shipped ones are `LayerPortal` + `fixed`).
// See change: add-context-breakdown-view (ui-plan S1-S3).
import { ContextRing, ContextRingButton } from "@app/components/session/ContextRing.tsx";
import { DEFAULT_OPENSPEC_CONFIG } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { MobileProvider } from "@app/hooks/useMobile.tsx";
import { DashboardPage, locateSession, sessionTarget } from "@locate/dashboard-page.tsx";
import { mdiChevronLeft, mdiClose } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock, Tap } from "mock-site/kit";
import { type ReactNode, useEffect, useRef } from "react";
import { BreakdownRing, DetailsContent, PANEL, PopoverBody } from "./breakdown.tsx";
import { BREAKDOWN, OVER, usageOf } from "./data.ts";
import { RingSwap } from "./swap.tsx";

const CWD = "/Users/robson/Project/pi-agent-dashboard";
const SESSIONS = [
  locateSession("s-main", "Context breakdown view", CWD, { status: "streaming", piVersion: "0.74.2" }),
  locateSession("s-docs", "Docs: composer dock", CWD, { piVersion: "0.74.2" }),
  locateSession("s-mem", "recall tuning for memory search", "/Users/robson/Project/pi-hermes-memory", { piVersion: "0.74.2" }),
];
const USAGE = usageOf(BREAKDOWN);

// ---- stable selectors / hide helpers for RingSwap ----
const DESKTOP_RING = '[data-testid="context-ring"]';
// Phone pages: the mobile header's `ContextRingButton`. A headless check renders the pane at desktop size (no 375px iframe),
// where the header shows the desktop ring instead; the swap accepts both so the script runs either way.
const TOUCH_RING = '[data-testid="context-ring-button"], [data-testid="context-ring"]';
const hideTouchWrapper = (ring: HTMLElement) =>
  ring.dataset.testid === "context-ring-button" ? (ring.parentElement as HTMLElement) : ring; // ContextRingButton's `div.relative`

/** Parent markup: a chat pane for the header to sit above (the part itself is not under review). */
function Chat({ children }: { children?: ReactNode }) {
  return (
    <div className="relative flex h-full flex-col gap-3 overflow-hidden bg-[var(--bg-primary)] p-4 text-sm" data-testid="chat-stand-in">
      <div className="max-w-[70%] self-end rounded-xl bg-[var(--bg-tertiary)] px-3 py-2 text-[var(--text-primary)]">
        Why does this session start at 13% before I typed anything?
      </div>
      <div className="max-w-[80%] rounded-xl border border-[var(--border-secondary)] px-3 py-2 text-[var(--text-secondary)]">
        Tool definitions (45 tools) and the skills catalogue are sent with every request, before your first message. Tools alone are 31.4k tokens.
      </div>
      <div className="max-w-[70%] self-end rounded-xl bg-[var(--bg-tertiary)] px-3 py-2 text-[var(--text-primary)]">
        Which tools cost the most?
      </div>
      {children}
    </div>
  );
}

const closeBtn = "flex min-h-8 min-w-8 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]";

/** Desktop page: real header + chat; `ring` replaces the header ring, `inChat` draws into the chat pane, `over` over the whole pane. */
function Desk({ ring, inChat, over, h = 460, usage = USAGE }: { ring: ReactNode; inChat?: ReactNode; over?: ReactNode; h?: number; usage?: typeof USAGE }) {
  return (
    <div className="relative" style={{ height: h }}>
      <DashboardPage
        bare
        sessions={SESSIONS}
        open="s-main"
        contextUsage={usage}
        part={
          <>
            <Chat>{inChat}</Chat>
            <RingSwap target={DESKTOP_RING}>{ring}</RingSwap>
          </>
        }
      />
      {over}
    </div>
  );
}

/** Phone page: real MobileShell detail + `SessionHeader` (mobile header with `ContextRingButton`). */
function Phone({ ring, over, h = 640, usage = USAGE }: { ring: ReactNode; over?: ReactNode; h?: number; usage?: typeof USAGE }) {
  return (
    <div className="relative" style={{ height: h }}>
      <MobileProvider>
        <DashboardPage
          phone
          sessions={SESSIONS}
          open="s-main"
          contextUsage={usage}
          part={
            <>
              <Chat />
              <RingSwap target={TOUCH_RING} hide={hideTouchWrapper}>{ring}</RingSwap>
            </>
          }
        />
      </MobileProvider>
      {over}
    </div>
  );
}

// ---- Current rings (the SHIPPED components, ringed) ----
const currentDesktopRing = (
  <Issue n={1} tip="Tooltip only, no categories">
    <ContextRing usage={USAGE} />
  </Issue>
);
/** Shipped `ContextRingButton`, opened once on mount so the drawn state shows today's one-line popover. */
function OpenedShippedRing({ n }: { n: number }) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => { box.current?.querySelector("button")?.click(); }, []);
  return (
    <span ref={box} className="inline-flex">
      <Issue n={n} tip="Popover is one line of text">
        <ContextRingButton usage={USAGE} cost={BREAKDOWN.cost} />
      </Issue>
    </span>
  );
}
const currentTouchRing = (n: number) => <OpenedShippedRing n={n} />;

// ---- Proposed ring ----
const fixRing = (n: number, tip = "Ring is a button") => (el: ReactNode) => <Fix n={n} tip={tip}>{el}</Fix>;
const fixPanel = (n: number, tip = "Breakdown popover") => (el: ReactNode) => <Fix n={n} tip={tip} block>{el}</Fix>;

// ---- Details surfaces (drawn in place; production: Dialog / right drawer / full-screen sheet) ----
function Title({ onCloseLabel = "Close" }: { onCloseLabel?: string }) {
  return (
    <div className="flex items-center gap-2">
      <h3 className="m-0 text-lg font-semibold text-[var(--text-primary)]">Context breakdown</h3>
      <button type="button" aria-label={onCloseLabel} className={`${closeBtn} ml-auto`}>
        <Icon path={mdiClose} size={0.8} />
      </button>
    </div>
  );
}

/** Variant A: modal dialog, same classes as `ui:dialog` (overlay + `rounded-xl` panel), ~720px. */
const DialogA = (
  <div className="absolute inset-0 z-raised flex items-center justify-center" data-testid="details-variant-a">
    <div className="absolute inset-0 bg-[var(--bg-overlay)]" />
    <div className="relative mx-4 w-full max-w-[720px]">
      <Fix n={1} tip="Modal dialog, chat dimmed" block>
        <div role="dialog" aria-modal="true" aria-label="Context breakdown" className="max-h-[640px] space-y-4 overflow-y-auto rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-5 shadow-xl">
          <Title />
          <DetailsContent b={BREAKDOWN} />
        </div>
      </Fix>
    </div>
  </div>
);

/** Variant B: right drawer inside the chat pane (`role="complementary"`, not a dialog: no focus trap, chat stays readable), ~420px. */
const DrawerB = (
  <div className="absolute inset-y-4 right-0 flex w-[420px] max-w-full" data-testid="details-variant-b">
    <Fix n={1} tip="Drawer, chat stays visible" block>
      <aside role="complementary" aria-label="Context breakdown" className="flex h-full min-h-0 flex-col overflow-hidden rounded-l-xl border border-r-0 border-[var(--border-secondary)] bg-[var(--bg-secondary)] shadow-xl">
        <div className="border-b border-[var(--border-primary)] p-3">
          <Title />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <DetailsContent b={BREAKDOWN} narrow />
        </div>
      </aside>
    </Fix>
  </div>
);

/** Phone sheet: full-screen, back chevron + title. */
const SheetPhone = (
  <div className="absolute inset-0 z-raised flex" data-testid="details-sheet">
    <Fix n={4} tip="Full-screen sheet" block>
      <div role="dialog" aria-modal="true" aria-label="Context breakdown" className="flex h-full min-h-0 flex-col bg-[var(--bg-primary)]">
        <div className="flex items-center gap-1 border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] px-1 py-1">
          <button type="button" aria-label="Back" className={`${closeBtn} min-h-[44px] min-w-[44px]`}>
            <Icon path={mdiChevronLeft} size={1} />
          </button>
          <h3 className="m-0 text-base font-semibold text-[var(--text-primary)]">Context breakdown</h3>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <DetailsContent b={BREAKDOWN} narrow />
        </div>
      </div>
    </Fix>
  </div>
);

// ---- States: the popover alone, one per state ----
function StateCard({ n, tip, label, children }: { n: number; tip: string; label: string; children: ReactNode }) {
  return (
    <div className="p-1">
      <div className="mb-4 text-xs font-medium text-[var(--text-secondary)]">{label}</div>
      <div className="w-80 max-w-full">
        <Fix n={n} tip={tip} block>
          <div className={PANEL}>{children}</div>
        </Fix>
      </div>
    </div>
  );
}

// ---- Locate ----
const locatePart = <Chat />;
const locateRing = <BreakdownRing b={BREAKDOWN} />;
const locateTouchRing = <BreakdownRing b={BREAKDOWN} variant="touch" />;

// Host APIs the real shell reads (shapes captured from the client code): none changes what is reviewed.
const fixtures = (): Fixtures => ({
  http: {
    "GET /api/acp/agents": () => [],
    "GET /api/openspec/config": () => ({ success: true, data: DEFAULT_OPENSPEC_CONFIG }),
    "GET /api/preferences/claude-subscription-compat": () => ({ value: false }),
    "GET /api/session/:id/vault-bindings": () => ({ bindings: [] }),
    "GET /api/plugins/blackhole/status": () => ({ installed: false }),
  },
});

const mock: Mock = {
  title: "Context ring - breakdown popover and details",
  category: "Session header",
  change: "add-context-breakdown-view",
  fixtures,
  locate: {
    page: (
      <DashboardPage
        sessions={SESSIONS}
        contextUsage={USAGE}
        part={
          <>
            {locatePart}
            <RingSwap target={DESKTOP_RING}>{locateRing}</RingSwap>
          </>
        }
      />
    ),
    script: [
      { say: "Open the session", target: sessionTarget("s-main"), act: "click", expect: "context-breakdown-trigger" },
      { say: "Click the context ring", target: "context-breakdown-trigger", act: "click", expect: "context-breakdown-popover" },
      { say: "the breakdown popover", target: "context-breakdown-popover", act: "spot" },
    ],
    phone: {
      page: (
        <MobileProvider>
          <DashboardPage
            phone
            sessions={SESSIONS}
            contextUsage={USAGE}
            part={
              <>
                {locatePart}
                <RingSwap target={TOUCH_RING} hide={hideTouchWrapper}>{locateTouchRing}</RingSwap>
              </>
            }
          />
        </MobileProvider>
      ),
      script: [
        { say: "Open the session", target: sessionTarget("s-main"), act: "click", expect: "context-breakdown-trigger" },
        { say: "Tap the context ring", target: "context-breakdown-trigger", act: "click", expect: "context-breakdown-popover" },
        { say: "the breakdown popover", target: "context-breakdown-popover", act: "spot" },
      ],
    },
  },
  frames: [
    {
      title: "Desktop popover",
      width: 1040,
      why: "Today the ring is a passive meter with a tooltip. The ring becomes a button that shows the breakdown.",
      current: <Desk ring={currentDesktopRing} />,
      proposed: (
        <Desk
          ring={<BreakdownRing b={BREAKDOWN} defaultOpen wrapButton={fixRing(1)} wrapPanel={fixPanel(2)} detailsWrap={(el) => <Tap>{el}</Tap>} />}
        />
      ),
    },
    {
      title: "Desktop popover - click and Escape",
      width: 1040,
      why: "Real clicks: the ring opens the popover, Escape closes it and focus returns to the ring.",
      proposed: <Desk ring={<BreakdownRing b={BREAKDOWN} />} />,
      script: [
        { say: "Click the ring", target: "context-breakdown-trigger", act: "click", expect: "context-breakdown-popover" },
        { say: "the breakdown", target: "context-breakdown-popover", act: "hover" },
        {
          say: "Escape closes it",
          target: "context-breakdown-popover",
          act: "press",
          key: "Escape",
          expect: (d: ParentNode) => !d.querySelector('[data-testid="context-breakdown-popover"]'),
        },
      ],
    },
    {
      title: "Details - Variant A modal dialog",
      width: 1040,
      why: "Details opens a centred modal dialog (~720px) over a dimmed chat. Focus trapped, Escape closes.",
      proposed: <Desk h={720} ring={<BreakdownRing b={BREAKDOWN} />} over={DialogA} />,
    },
    {
      title: "Details - Variant B right drawer",
      width: 1040,
      why: "Details opens a non-modal drawer (~420px, complementary landmark, close button, no focus trap) in the chat pane: the chat stays visible and usable.",
      proposed: <Desk h={720} ring={<BreakdownRing b={BREAKDOWN} />} inChat={DrawerB} />,
    },
    {
      title: "Mobile",
      phone: true,
      why: "Phone: the ring button opens the breakdown popover; Details opens a full-screen sheet.",
      steps: [
        { label: "today: one line", proposed: <Phone ring={currentTouchRing(1)} /> },
        {
          label: "popover",
          proposed: (
            <Phone
              ring={<BreakdownRing b={BREAKDOWN} variant="touch" defaultOpen wrapButton={fixRing(2)} wrapPanel={fixPanel(3)} detailsWrap={(el) => <Tap>{el}</Tap>} />}
            />
          ),
        },
        { label: "details sheet", proposed: <Phone ring={<BreakdownRing b={BREAKDOWN} variant="touch" />} over={SheetPhone} /> },
      ],
    },
    {
      title: "States",
      width: 1040,
      why: "Popover states: no breakdown yet (Details disabled) and over the window.",
      proposed: (
        <div className="flex flex-wrap gap-4 bg-[var(--bg-primary)] p-4" data-testid="states">
          <StateCard n={1} tip="Hint, Details disabled" label="No breakdown yet"><PopoverBody b={BREAKDOWN} state="pending" /></StateCard>
          <StateCard n={2} tip="Bar full, Free is 0" label="Over window (200k model, 214.0k used)"><PopoverBody b={OVER} /></StateCard>
        </div>
      ),
    },
  ],
};
export default mock;
