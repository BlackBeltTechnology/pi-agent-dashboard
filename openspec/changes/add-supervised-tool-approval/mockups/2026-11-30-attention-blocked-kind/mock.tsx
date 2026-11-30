// DECISION: how a pending prompt's pi `blockedKind` reaches the session list (design D16).
//  - Current  = the SHIPPED activity slot (`ActivityIndicator`) and `SessionCard`. Only `ask_user` and the path
//               gate raise "Needs you"; an extension prompt reads as the running tool or "Idle".
//  - Proposed = `needsOperator`: an effective kind `permission` or `auth` counts as needing the operator.
//               `permission` reuses the real "Needs you" path (rendered through the shipped component by
//               setting the flag the new predicate will set). `auth` is the one NEW visual: "Sign-in needed",
//               a link to the fixed route /settings/providers (never taken from prompt metadata).
//               `question` from a plain extension select stays as today (unringed rows).
// See change: add-supervised-tool-approval (design D3, D16; task 5.4b).
import { mdiLogin } from "@mdi/js";
import { Icon } from "@mdi/react";
import { ActivityIndicator } from "@app/components/session/SessionCard.tsx";
import { SessionCard } from "@app/components/session/SessionCard.tsx";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import { UiPrimitiveProvider } from "@rt/index.ts";
import { createSlotRegistry, PluginContextProvider } from "@rt/host.ts";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { DEFAULT_OPENSPEC_CONFIG } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { Fix, Issue, type Fixtures, type Mock } from "mock-site/kit";
import { type ReactNode, useMemo } from "react";

const T0 = Date.parse("2026-11-30T14:20:00Z");
const CWD = "/Users/robson/Project/pi-agent-dashboard";

function sess(id: string, name: string, extra: Partial<DashboardSession> & Record<string, unknown> = {}): DashboardSession {
  return {
    id,
    name,
    cwd: CWD,
    source: "tui",
    status: "idle",
    startedAt: T0 - 42 * 60_000,
    tokensIn: 96_300,
    tokensOut: 12_850,
    cost: 1.87,
    ...extra,
  } as DashboardSession;
}

// Real prompt situations (the bridge's PromptBus request + the session fields the server broadcasts today).
const DEPLOY = sess("3f9a1c22-6b0e-4d71-9a58-1e2c7b4d9f03", "release-v0.31-cut", { status: "streaming", currentTool: "deploy_preview" });
const LOGIN = sess("8c4e2a91-0d37-4b6f-b1a2-5e9d3c7f0a46", "gmail-triage", { status: "idle" });
const CONFIRM = sess("b17d5e03-9a2c-4e88-8f61-0c3a9d2e7b15", "prune-old-worktrees", { status: "streaming", currentTool: "worktree_prune" });
const QUESTION = sess("e5a07c39-4f1d-42b6-9e30-7d8b2c1f6a94", "pick-changelog-section", { status: "idle" });
const ASK = sess("0d6b9f47-2e15-4c3a-a8d9-6f1e0b5c3a72", "plan-pi-core-bump", { status: "streaming", currentTool: "ask_user" });
const SESSIONS = [DEPLOY, LOGIN, CONFIRM, QUESTION, ASK];

/** What `needsOperator` adds on top of today's fields, expressed through the flag the shipped card already reads. */
const asNeedsOperator = (s: DashboardSession): DashboardSession => ({ ...s, awaitingFileAccess: true }) as DashboardSession;

const primitives = createHostPrimitiveRegistry();
function Host({ children }: { children: ReactNode }) {
  const registry = useMemo(() => {
    try {
      localStorage.setItem("dashboard:theme", document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark");
    } catch {
      /* sandboxed frame */
    }
    return createSlotRegistry();
  }, []);
  return (
    <UiPrimitiveProvider value={primitives}>
      <ThemeProvider>
        <PluginContextProvider registry={registry} sessions={SESSIONS}>
          {children}
        </PluginContextProvider>
      </ThemeProvider>
    </UiPrimitiveProvider>
  );
}

/** PROPOSED (new): the `auth` activity label. Same slot classes and glyph tokens as the shipped "Needs you". */
function SignInNeeded() {
  return (
    <span className="text-[var(--text-secondary)] truncate inline-flex items-center gap-0.5" data-testid="activity-sign-in">
      <span aria-hidden="true" data-status-dot="needs-you" className="inline-flex flex-shrink-0 text-[var(--status-needs-you)]">
        <Icon path={mdiLogin} size={0.5} />
      </span>{" "}
      <a
        href="/settings/providers"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation(); // the card itself selects the session; the link must not
        }}
        className="underline underline-offset-2 hover:text-[var(--text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
      >
        Sign-in needed
      </a>
    </span>
  );
}

/** One activity-slot row: the prompt situation on the left (mock caption), the real slot on the right. */
function Row({ what, kind, children }: { what: string; kind: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_9.5rem] items-center gap-3 border-b border-[var(--border-primary)] px-3 pb-2 pt-3 text-xs">
      <div className="min-w-0">
        <div className="truncate text-[var(--text-primary)]">{what}</div>
        <code className="font-mono text-[10.5px] text-[var(--text-tertiary)]">{kind}</code>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const slot = (s: DashboardSession) => <ActivityIndicator session={s} hasWidgetBarPrompt={false} />;

function Slots({ side }: { side: "current" | "proposed" }) {
  const p = side === "proposed";
  const R = p ? Fix : Issue;
  return (
    <Host>
      <div className="flex w-full flex-col gap-3 bg-[var(--bg-secondary)] px-3 pb-1 pt-4">
        <R n={1} tip={p ? "permission claim: Needs you" : "Blocked, reads as working"} block>
          <Row what="Extension tool asks: Deploy to preview?" kind='ctx.ui.select · blockedKind "permission"'>
            {slot(p ? asNeedsOperator(DEPLOY) : DEPLOY)}
          </Row>
        </R>
        <R n={2} tip={p ? "auth: Sign-in needed link" : "Blocked, reads as Idle"} block>
          <Row what="Gmail extension needs a Google sign-in" kind='ctx.ui.input · blockedKind "auth"'>
            {p ? <SignInNeeded /> : slot(LOGIN)}
          </Row>
        </R>
        <R n={3} tip={p ? "confirm defaults to permission" : "Blocked, reads as working"} block>
          <Row what="Extension tool confirms: Remove 4 worktrees?" kind="ctx.ui.confirm · default kind">
            {slot(p ? asNeedsOperator(CONFIRM) : CONFIRM)}
          </Row>
        </R>
        <Row what="Extension command asks: Which section?" kind="ctx.ui.select · default question">
          {slot(QUESTION)}
        </Row>
        <Row what="Agent asks with ask_user" kind="ask_user · question">
          {slot(ASK)}
        </Row>
      </div>
    </Host>
  );
}

const noop = () => {};
const card = (s: DashboardSession) => (
  <ul className="m-0 list-none p-0">
    <SessionCard session={s} onSelect={noop} now={T0} showGitInfo={false} isHidden={false} onArchive={noop} allSessions={SESSIONS} />
  </ul>
);

function Cards({ side }: { side: "current" | "proposed" }) {
  const p = side === "proposed";
  return (
    <Host>
      <div className="flex w-full max-w-[300px] flex-col gap-3 bg-[var(--bg-primary)] p-3">
        {p ? (
          <Fix n={1} tip="Needs you + input stripes" block>{card(asNeedsOperator(DEPLOY))}</Fix>
        ) : (
          <Issue n={1} tip="Looks busy; it is waiting on you" block>{card(DEPLOY)}</Issue>
        )}
        {card(QUESTION)}
        {card(ASK)}
      </div>
    </Host>
  );
}

const fixtures = (): Fixtures => ({
  http: {
    "GET /api/acp/agents": () => [],
    "GET /api/openspec/config": () => ({ success: true, data: DEFAULT_OPENSPEC_CONFIG }),
  },
});

const mock: Mock = {
  title: "Session attention - prompt blocked kind",
  category: "Sessions",
  change: "add-supervised-tool-approval",
  fixtures,
  frames: [
    {
      title: "Activity slot - one row per prompt kind",
      width: 460,
      why: "permission and auth prompts from extensions block the agent but read as working or Idle today.",
      current: <Slots side="current" />,
      proposed: <Slots side="proposed" />,
    },
    {
      title: "Session cards - permission claim in the list",
      width: 340,
      why: "The real card picks up Needs you and the input stripes; question and ask_user rows are unchanged.",
      current: <Cards side="current" />,
      proposed: <Cards side="proposed" />,
    },
    {
      title: "Activity slot - phone",
      phone: true,
      why: "At 375px the Sign-in needed link must stay one line and keep a visible focus ring.",
      current: <Slots side="current" />,
      proposed: <Slots side="proposed" />,
    },
  ],
};
export default mock;
