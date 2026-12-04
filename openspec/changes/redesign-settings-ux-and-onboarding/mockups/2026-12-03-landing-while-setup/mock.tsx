// Decision board (static, no script): what a first-run user sees instead of the full, empty dashboard.
// Decided 2026-12-03: D1 = setup inside the full site, keeping today's greeting (E full-screen rejected).
// Current = the WHOLE real site (real SessionList sidebar + first-run LandingPage), because the
// first-look clutter is what to fix (user, 2026-12-03). Proposed views reuse ONLY accepted parts:
// `SetupFlow` (setup on the start page, beside the sidebar) from the accepted setup-flow mock. After Skip or leaving, the SAME start page
// shows again at the next step (user, 2026-12-03): no separate "Continue setup" card on the start page.
// Research (2026-12-03):
// - Linear: setup full screen outside the app shell; form left, blurred preview of the real app
//   right; progress dots; Skip beside the main button; after Finish the real app, no tour; skipped
//   steps come back as a small "Try" list. Its blurred app preview is NOT used: here it would show the old checklist (useronboarding.academy/onboarding-teardowns/linear).
// - NN/g: pushed tutorials get skipped; dismiss must be reversible (nngroup.com/articles/onboarding-tutorials).
// - A first choice only if it changes the next task; ticks only for verified work; afterwards a
//   compact summary, never modal + checklist + tour at once (onboardingoptimization.com).
// Locate shows the whole site today; no frame script on purpose: a small, motion-free question board.
import { DashboardPage } from "@locate/dashboard-page.tsx";
import { FullSite } from "@locate/full-site.tsx";
import { BTN } from "@locate/settings-next.tsx";
import har from "@locate/settings.har.json";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import type { ComponentProps, ReactNode } from "react";
import { SetupFlow } from "../2026-12-01-settings-setup-flow/mock.tsx";

const H = 680;
/** Welcome and Connect a model done (Anthropic tested, 14 models): next is Default model. */
const PROGRESSED = { step: "model", test: "ok", count: 14, provider: "anthropic", key: "sk-ant-api03-demo-key" } as const;
const fixtures = (): Fixtures => ({ har });
const box = (n: ReactNode, h = H) => <div style={{ height: h }}>{n}</div>;
const current = <Issue n="1" tip="Full dashboard before anything works" block>{box(<FullSite />)}</Issue>;

/** Today's greeting (same markup as LandingPage), kept above the setup. "Three" -> "A few":
 *  the setup counts 3 steps (Connect a model, Default model, Project folder). */
function Greeting() {
  return (
    <div className="text-center">
      <div className="mb-2 text-6xl text-[var(--accent-primary)] opacity-50" aria-hidden="true">π</div>
      <div className="text-lg font-semibold text-[var(--text-primary)]">Welcome to pi-dashboard</div>
      <p className="mt-1 text-xs text-[var(--text-secondary)]">A few quick steps to get your first session running.</p>
    </div>
  );
}

/** D1 (chosen 2026-12-03): the start page = greeting + the accepted /setup steps, inside the full site. */
function FirstRunMain({ init = { step: "welcome" } }: { init?: ComponentProps<typeof SetupFlow>["init"] }) {
  return (
    <div className="h-full overflow-auto">
      <div className="flex justify-end px-4 pt-3">
        <Fix n="3" tip="Skip is always there">
          <button type="button" className={BTN} data-testid="setup-skip-all">Skip setup</button>
        </Fix>
      </div>
      <Fix n="2" tip="Today's greeting stays" block><Greeting /></Fix>
      <SetupFlow init={init} />
    </div>
  );
}

const mock: Mock = {
  title: "Question: first run - greeting + setup inside the full site",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  fixtures,
  locate: {
    page: <FullSite />, fixtures, width: 1280, height: 680,
    script: [{ say: "The whole site a first-run user lands on", target: '[data-testid="full-site"]', act: "spot" }],
    phone: { page: <DashboardPage phone sessions={[]} part={<div />} />, fixtures, script: [{ say: "The phone start screen", target: '[data-testid="mobile-shell"]', act: "spot" }] },
  },
  frames: [
    {
      title: "D1 - greeting + setup inside the full site (chosen)", width: 1280,
      why: "The site stays; its start page is the greeting plus one setup question at a time.",
      current,
      proposed: <Fix n="1" tip="Setup is the start page" block>{box(<FullSite main={<FirstRunMain />} />)}</Fix>,
    },
    {
      title: "Coming back later - the same start page, progressed", width: 1280,
      why: "Skip or leave any time; the start page stays the same and opens at the next step. No separate card.",
      current,
      proposed: <Fix n="1" tip="Same page, next step" block>{box(<FullSite main={<FirstRunMain init={PROGRESSED} />} />)}</Fix>,
    },
    {
      title: "D1 on a phone", phone: true,
      why: "The sidebar sits behind the menu button, so the start page is the greeting and the setup in one column.",
      proposed: <Fix n="1" tip="One column, Skip setup on top" block>{box(<FirstRunMain />, 760)}</Fix>,
    },
  ],
};
export default mock;
