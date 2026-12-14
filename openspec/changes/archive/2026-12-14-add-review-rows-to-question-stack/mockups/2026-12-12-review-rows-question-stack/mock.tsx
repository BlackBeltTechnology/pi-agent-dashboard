// DECISION: list unread (finished / crashed) sessions in the header question stack.
//  - Current  = the SHIPPED `QuestionStack` (real component, real store): purple pill with the open-question
//               count, panel lists questions only; finished sessions never appear.
//  - Proposed = one pill split into two counts [? questions | o review], a "To review" section below
//               "Needs you" (label, change chip, "Turn finished" / red "Crashed", age, no preview).
//               Activating a review row opens the session, which clears `unread` -> the row disappears.
//               The proposed pill/panel are mock-local (the component does not exist yet); classes and
//               tokens copy the shipped QuestionStack so only the ringed parts differ.
// See change: add-review-rows-to-question-stack (design D3, D4).
import { QuestionStack } from "@app/components/questions/QuestionStack.tsx";
import { QuestionStackStore } from "@app/lib/questions/question-store.ts";
import { formatRelativeTime } from "@app/lib/util/format.ts";
import type { QuestionRow } from "@blackbelt-technology/pi-dashboard-shared/question-types.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { DashboardPage, locateSession } from "@locate/dashboard-page.tsx";
import { mdiArrowRight, mdiCloseCircle, mdiCommentQuestion, mdiRadioboxMarked } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useMemo, useState } from "react";

const CLOCK = "2026-12-12T10:00:00Z";
const NOW = Date.parse(CLOCK);
const CWD_DASH = "/Users/robson/Project/pi-agent-dashboard";
const CWD_SHOP = "/Users/robson/Project/shop-web";

// ---- data (server shapes) -------------------------------------------------------------------------------

const QUESTIONS: QuestionRow[] = [
  {
    id: "q-7f3a9c1e",
    sessionId: "s-bump",
    sessionLabel: "plan-pi-core-bump",
    changeName: "bump-pi-core-0-81",
    preview: "Which pi-core version should the lockfile pin: 0.81.2 (latest) or 0.81.0 (the one CI tested)?",
    type: "select",
    askedAt: NOW - 60_000,
    briefStatus: "provided",
  },
  {
    id: "q-2b8e4d07",
    sessionId: "s-docs",
    sessionLabel: "docs-sync",
    preview: "Overwrite chat/questions-approvals.mdx with the regenerated version?",
    type: "confirm",
    origin: "file",
    askedAt: NOW - 4 * 60_000,
    briefStatus: "provided",
  },
];

interface Review {
  sessionId: string;
  label: string;
  changeName?: string;
  reason: "turn_end" | "crash";
  settledAt: number;
}

const REVIEWS: Review[] = [
  { sessionId: "s-cart", label: "Fix flaky cart test", reason: "turn_end", settledAt: NOW - 2 * 60_000 },
  { sessionId: "s-ntfy", label: "ship-batch #3", changeName: "add-ntfy-push-transport", reason: "turn_end", settledAt: NOW - 9 * 60_000 },
  { sessionId: "s-deploy", label: "deploy-preview script", reason: "crash", settledAt: NOW - 12 * 60_000 },
];

const SESSIONS: DashboardSession[] = [
  locateSession("s-bump", "plan-pi-core-bump", CWD_DASH, { status: "streaming", currentTool: "ask_user" }),
  locateSession("s-docs", "docs-sync", CWD_DASH, { status: "streaming", currentTool: "ask_user" }),
  locateSession("s-ntfy", "ship-batch #3", CWD_DASH, { unread: true, lastSettledAt: NOW - 9 * 60_000 }),
  locateSession("s-deploy", "deploy-preview script", CWD_DASH, { unread: true, lastSettledAt: NOW - 12 * 60_000 }),
  locateSession("s-cart", "Fix flaky cart test", CWD_SHOP, { unread: true, lastSettledAt: NOW - 2 * 60_000 }),
  locateSession("s-lint", "Biome ratchet cleanup", CWD_SHOP, { status: "streaming" }),
];

/** Fixture-backed panes run in their own document, so the shipped panel's body portal stays inside the pane. */
const ownDocument = (): Fixtures => ({ http: { "GET /api/plugins/blackhole/status": () => ({ installed: false }) } });

// ---- Current: the shipped component ----------------------------------------------------------------------

function ShippedStack() {
  const store = useMemo(() => {
    const s = new QuestionStackStore();
    s.set(QUESTIONS);
    return s;
  }, []);
  return <QuestionStack sessions={SESSIONS} onOpenSession={() => {}} store={store} />;
}

// ---- Proposed: split pill + two-section panel (mock-local, shipped classes) ------------------------------

const age = (from: number) => `${formatRelativeTime(NOW - from)} ago`;

function SplitPill({ q, r, onClick, open }: { q: number; r: number; onClick: () => void; open: boolean }) {
  const parts = [q > 0 ? `${q} open question${q === 1 ? "" : "s"}` : "", r > 0 ? `${r} to review` : ""].filter(Boolean);
  return (
    <button
      type="button"
      data-testid="question-pill"
      aria-label={parts.join(", ")}
      aria-expanded={open}
      aria-haspopup="true"
      onClick={onClick}
      className="question-pill inline-flex min-h-6 items-stretch overflow-hidden rounded border border-[var(--border-secondary)] text-[10px] leading-none tabular-nums focus-ring"
    >
      {q > 0 && (
        <span data-testid="pill-questions" className="inline-flex items-center gap-0.5 bg-[var(--tint-purple-bg)] px-1.5 text-[var(--tint-purple-fg)]">
          <Icon path={mdiCommentQuestion} size={0.5} className="text-[var(--status-needs-you)]" />
          {q}
        </span>
      )}
      {q > 0 && r > 0 && <span aria-hidden="true" className="w-px bg-[var(--border-secondary)]" />}
      {r > 0 && (
        <span
          data-testid="pill-review"
          className="inline-flex items-center gap-0.5 px-1.5 text-[var(--text-primary)]"
          style={{ backgroundColor: "color-mix(in srgb, var(--status-unread) 10%, var(--bg-tertiary))" }}
        >
          <Icon path={mdiRadioboxMarked} size={0.5} className="text-[var(--status-unread)]" />
          {r}
        </span>
      )}
    </button>
  );
}

function SectionHeading({ children }: { children: ReactNode }) {
  return <h2 className="px-3 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wide text-[var(--text-tertiary)]">{children}</h2>;
}

function QuestionItem({ row }: { row: QuestionRow }) {
  return (
    <li>
      <button type="button" className="flex w-full flex-col gap-0.5 rounded bg-[var(--bg-tertiary)] px-2 py-1.5 text-left hover:bg-[var(--bg-hover)] focus-ring">
        <span className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-[var(--text-primary)]">
            {row.sessionLabel}
            {row.changeName && <span className="ml-1.5 rounded bg-[var(--bg-surface)] px-1 py-0.5 text-[10px] font-normal text-[var(--text-secondary)]">{row.changeName}</span>}
          </span>
          <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-secondary)]">{age(row.askedAt)}</span>
        </span>
        <span className="line-clamp-2 text-[12px] text-[var(--text-secondary)]">{row.preview}</span>
        <span className="mt-0.5 flex items-center gap-2 text-[11px]">
          <span className="ml-auto inline-flex items-center gap-0.5 text-[var(--text-secondary)]">
            Go to session
            <Icon path={mdiArrowRight} size={0.5} />
          </span>
        </span>
      </button>
    </li>
  );
}

function ReviewItem({ review, onOpen, mobile }: { review: Review; onOpen: (id: string) => void; mobile?: boolean }) {
  const crash = review.reason === "crash";
  return (
    <li>
      <button
        type="button"
        data-testid={`review-row-${review.sessionId}`}
        onClick={() => onOpen(review.sessionId)}
        className={`flex w-full flex-col gap-0.5 rounded bg-[var(--bg-tertiary)] px-2 py-1.5 text-left hover:bg-[var(--bg-hover)] focus-ring ${mobile ? "min-h-[44px]" : ""}`}
      >
        <span className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-[var(--text-primary)]">
            {review.label}
            {review.changeName && <span className="ml-1.5 rounded bg-[var(--bg-surface)] px-1 py-0.5 text-[10px] font-normal text-[var(--text-secondary)]">{review.changeName}</span>}
          </span>
          <span className="shrink-0 text-[11px] tabular-nums text-[var(--text-secondary)]">{age(review.settledAt)}</span>
        </span>
        <span className="mt-0.5 flex items-center gap-2 text-[11px]">
          <span className={`inline-flex items-center gap-0.5 ${crash ? "text-[var(--severity-error-fg)]" : "text-[var(--text-secondary)]"}`}>
            <Icon path={crash ? mdiCloseCircle : mdiRadioboxMarked} size={0.45} className={crash ? "text-[var(--status-error)]" : "text-[var(--status-unread)]"} />
            {crash ? "Crashed" : "Turn finished"}
          </span>
          <span className="ml-auto inline-flex items-center gap-0.5 text-[var(--text-secondary)]">
            Go to session
            <Icon path={mdiArrowRight} size={0.5} />
          </span>
        </span>
      </button>
    </li>
  );
}

function ProposedPanel({ questions, reviews, onOpen, mobile, ring }: { questions: QuestionRow[]; reviews: Review[]; onOpen: (id: string) => void; mobile?: boolean; ring?: string }) {
  const reviewSection = reviews.length > 0 && (
    <section data-testid="review-section" aria-label="To review">
      <SectionHeading>To review · {reviews.length}</SectionHeading>
      <ul className="m-0 flex list-none flex-col gap-1 px-2 pb-2">
        {reviews.map((r) => (
          <ReviewItem key={r.sessionId} review={r} onOpen={onOpen} mobile={mobile} />
        ))}
      </ul>
    </section>
  );
  const body = (
    <>
      {questions.length > 0 && (
        <section aria-label="Needs you">
          <SectionHeading>Needs you · {questions.length}</SectionHeading>
          <ul className="m-0 flex list-none flex-col gap-1 px-2 pb-2">
            {questions.map((q) => (
              <QuestionItem key={q.id} row={q} />
            ))}
          </ul>
        </section>
      )}
      {ring && reviewSection ? (
        <Fix n={ring} tip="New: To review section" block>
          {reviewSection}
        </Fix>
      ) : (
        reviewSection
      )}
    </>
  );
  if (mobile) {
    return (
      <>
        <div aria-hidden="true" className="fixed inset-0 z-overlay bg-[var(--bg-overlay)]" />
        <div role="region" aria-label="Notifications" data-testid="question-panel" style={{ maxHeight: "80vh" }} className="fixed inset-x-0 bottom-0 z-popover flex flex-col overflow-y-auto rounded-t-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] shadow-xl">
          <div aria-hidden="true" className="mx-auto mt-2 h-1 w-10 rounded bg-[var(--border-secondary)]" />
          {body}
        </div>
      </>
    );
  }
  return (
    <div role="region" aria-label="Notifications" data-testid="question-panel" className="absolute left-0 right-0 top-full z-popover flex flex-col rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] shadow-xl">
      {body}
    </div>
  );
}

function ProposedStack({ questions = QUESTIONS, reviews = REVIEWS, startOpen = false, mobile = false, pillRing, panelRing }: { questions?: QuestionRow[]; reviews?: Review[]; startOpen?: boolean; mobile?: boolean; pillRing?: string; panelRing?: string }) {
  const [open, setOpen] = useState(startOpen);
  const [list, setList] = useState(reviews);
  // Opening the session sends `session_view` -> server clears `unread` -> the entry leaves on every browser.
  const openSession = (id: string) => {
    setOpen(false);
    setList((l) => l.filter((r) => r.sessionId !== id));
  };
  const pill = <SplitPill q={questions.length} r={list.length} open={open} onClick={() => setOpen((o) => !o)} />;
  return (
    <>
      {pillRing ? (
        <Fix n={pillRing} tip="Split pill: questions | review">
          {pill}
        </Fix>
      ) : (
        pill
      )}
      {open && <ProposedPanel questions={questions} reviews={list} onOpen={openSession} mobile={mobile} ring={panelRing} />}
    </>
  );
}

// ---- shared surroundings (R1): the sidebar header row, same in both panes --------------------------------

function HeaderRow({ children, minH = 360 }: { children: ReactNode; minH?: number }) {
  return (
    <div className="w-[320px] bg-[var(--bg-primary)] text-[var(--text-primary)]" style={{ minHeight: minH }}>
      <div data-testid="header-app-bar" className="relative flex items-center justify-end gap-1 border-b border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-2 py-1.5">
        <span className="mr-auto text-xs font-semibold text-[var(--text-secondary)]">Sessions</span>
        {children}
      </div>
    </div>
  );
}

// ---- Locate ---------------------------------------------------------------------------------------------

const locatePart = <div className="p-4 text-sm text-[var(--text-secondary)]">Session view</div>;

const mock: Mock = {
  title: "Question stack - To review rows",
  category: "Sessions",
  change: "add-review-rows-to-question-stack",
  locate: {
    page: <DashboardPage sessions={SESSIONS} part={locatePart} sidebarHeader={<ProposedStack />} />,
    clockAt: CLOCK,
    script: [
      { say: "Open the notification pill", target: "question-pill", act: "click", expect: "review-section" },
      { say: "the To review section", target: "review-section", act: "spot" },
    ],
    phone: {
      page: <DashboardPage phone sessions={SESSIONS} part={locatePart} sidebarHeader={<ProposedStack mobile />} />,
      clockAt: CLOCK,
      script: [
        { say: "Open the notification pill", target: "question-pill", act: "click", expect: "review-section" },
        { say: "the To review section", target: "review-section", act: "spot" },
      ],
    },
  },
  frames: [
    {
      title: "Header pill",
      why: "Finished sessions get their own cyan count next to the purple question count.",
      width: 340,
      fixtures: ownDocument,
      clockAt: CLOCK,
      current: (
        <HeaderRow minH={60}>
          <Issue n={1} tip="Only open questions are counted">
            <ShippedStack />
          </Issue>
        </HeaderRow>
      ),
      proposed: (
        <HeaderRow minH={60}>
          <ProposedStack pillRing="1" />
        </HeaderRow>
      ),
    },
    {
      title: "Panel - Needs you and To review",
      why: "Unread sessions without a question are listed under the questions; no preview, reason + age only.",
      width: 340,
      fixtures: ownDocument,
      clockAt: CLOCK,
      current: (
        <HeaderRow minH={480}>
          <Issue n={2} tip="Panel lists questions only">
            <ShippedStack />
          </Issue>
        </HeaderRow>
      ),
      proposed: (
        <HeaderRow minH={480}>
          <ProposedStack panelRing="2" />
        </HeaderRow>
      ),
      script: [{ say: "Open the panel", target: "question-pill", act: "click", expect: '[role="region"]' }],
      side: "both",
    },
    {
      title: "Only review entries",
      why: "With no open question the pill still renders, showing only the review segment.",
      width: 340,
      clockAt: CLOCK,
      proposed: (
        <HeaderRow minH={300}>
          <ProposedStack questions={[]} startOpen />
        </HeaderRow>
      ),
    },
    {
      title: "Open a review row - it clears",
      why: "Opening the session clears unread for every browser, so the row and its count go away.",
      width: 340,
      clockAt: CLOCK,
      proposed: (
        <HeaderRow minH={480}>
          <ProposedStack />
        </HeaderRow>
      ),
      script: [
        { say: "Open the panel", target: "question-pill", act: "click", expect: "review-section" },
        { say: "Open Fix flaky cart test", target: "review-row-s-cart", act: "click" },
        { say: "Count drops to 2", target: "pill-review", act: "wait", expect: (d) => d.querySelector('[data-testid="pill-review"]')?.textContent?.trim() === "2" },
      ],
    },
    {
      title: "Phone - bottom sheet",
      why: "Same two sections in the existing bottom sheet; rows keep the 44px touch target.",
      phone: true,
      clockAt: CLOCK,
      proposed: (
        <HeaderRow minH={700}>
          <ProposedStack mobile startOpen />
        </HeaderRow>
      ),
    },
  ],
};

export default mock;
