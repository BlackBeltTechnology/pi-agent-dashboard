// One notification center in the sidebar header. Spec: ../../specs/notification-center/spec.md.
import { Issue, type Mock } from "mock-site/kit";
import { fixtures } from "./data.ts";
import { ALL, HeaderAt, NoSidebar, Proposed, Today } from "./parts.tsx";

const OPEN = [
  { say: "Open the bell", target: '[data-testid="question-pill"][aria-label^="Notifications"]', act: "click" as const, expect: "question-panel" },
  { say: "the notification center", target: "question-panel", act: "spot" as const },
];
const WAITING = { q: true, r: true };
const FOCUS = { runs: true, access: true, recent: true };
const RECENT_ONLY = { recent: true };

const mock: Mock = {
  title: "Notification center",
  category: "Sidebar",
  fixtures,
  locate: {
    page: <Proposed compact height={640} />, script: OPEN,
    phone: { page: <Proposed compact phone width={375} height={760} />, script: OPEN },
  },
  frames: [
    {
      title: "Whole page", width: 1100, why: "Today four places show notifications. Proposed: toasts still pop up, everything else is behind the bell.",
      current: <Issue n={1} tip="Four places, missed toasts are lost" block><Today /></Issue>,
      proposed: <Proposed compact toast bellRing="1" />,
    },
    {
      title: "The center, open", width: 800, why: "Needs you and To review are unchanged. Three sections are new. Past toasts have no buttons.",
      proposed: <Proposed compact start rings="2" height={1300} />,
    },
    {
      title: "Bell A: split pill (rejected)", width: 520, why: "Keeps the two counts apart, as today. Wraps the row at 280 px with counts, at 411 px with every mark.",
      proposed: (
        <div className="flex flex-col gap-4 p-4">
          <HeaderAt width={280} state={{}} n="rest" tip="at rest" />
          <HeaderAt width={280} state={RECENT_ONLY} n="recent" tip="unseen error" />
          <HeaderAt width={280} state={WAITING} n="waiting" tip="question and reviews" />
          <HeaderAt width={280} state={ALL} n="all" tip="every mark" />
          <HeaderAt width={411} state={WAITING} n="waiting" tip="question and reviews" />
          <HeaderAt width={411} state={ALL} n="all" tip="every mark" />
        </div>
      ),
    },
    {
      title: "Bell B: one number (chosen)", width: 520, why: "One number for both, purple when a question waits. One line except at 280 px with every mark.",
      proposed: (
        <div className="flex flex-col gap-4 p-4">
          <HeaderAt width={280} state={{}} n="rest" tip="at rest" compact />
          <HeaderAt width={280} state={RECENT_ONLY} n="recent" tip="unseen error" compact />
          <HeaderAt width={280} state={WAITING} n="waiting" tip="question and reviews" compact />
          <HeaderAt width={280} state={ALL} n="all" tip="every mark" compact />
          <HeaderAt width={411} state={WAITING} n="waiting" tip="question and reviews" compact />
          <HeaderAt width={411} state={ALL} n="all" tip="every mark" compact />
        </div>
      ),
    },
    {
      title: "Crowded header", width: 560, why: "The bell with the update badge, and in the worst case the spec names: update, offline, remote access failed, a device waiting.",
      proposed: (
        <div className="flex flex-col gap-4 p-4">
          <HeaderAt width={280} state={{}} crowd="update" n="update-rest" tip="one update, at rest" compact />
          <HeaderAt width={320} state={{}} crowd="update" n="update-rest" tip="one update, at rest" compact />
          <HeaderAt width={411} state={{ q: true }} crowd="worst" n="worst-q" tip="worst case, one question" compact />
          <HeaderAt width={411} state={ALL} crowd="worst" n="worst-all" tip="worst case, every mark" compact />
          <HeaderAt width={460} state={ALL} crowd="worst" n="worst-all" tip="worst case, every mark" compact />
        </div>
      ),
    },
    {
      title: "Sidebar collapsed", width: 800, why: "The header is gone with the sidebar, so the bell sits on top of the Sessions tab. Only the one-number bell fits.",
      proposed: <NoSidebar ring="6" />,
    },
    {
      title: "Embedded, no sidebar", width: 800, why: "An embedded session keeps its Open full dashboard bar. The bell joins it, so it covers nothing.",
      proposed: <NoSidebar embed ring="7" />,
    },
    {
      title: "Nothing new", width: 600, why: "The bell stays, so the center is always in the same place.",
      proposed: <Proposed compact start state={{}} height={420} />,
    },
    {
      title: "Focus mode", width: 600, why: "The Waiting on you list shows questions and reviews, so the center holds the other three sections.",
      proposed: <Proposed compact start state={FOCUS} height={560} />,
    },
    {
      title: "Phone", phone: true, why: "Same content as a bottom sheet with 44 px buttons.",
      current: <Issue n={10} tip="Card and chip cover the list" block><Today width={375} height={760} /></Issue>,
      proposed: <Proposed compact phone width={375} height={760} start rings="10" />,
    },
  ],
};
export default mock;
