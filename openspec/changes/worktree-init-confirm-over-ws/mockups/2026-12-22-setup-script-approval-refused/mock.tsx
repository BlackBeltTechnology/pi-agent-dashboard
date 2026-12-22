// DECISION: how the folder banner says that approving a setup script did not go through.
//  - Current  = the SHIPPED `FolderActionBanner` + `WorktreeInitChip`, fed the new refusal codes unchanged:
//               "Init failed" and a monospace `code · message`, although nothing ran.
//  - Proposed = same banner, same error colours, same Retry position; the title says what happened
//               ("Script not approved", or "Approval not confirmed" when the outcome is unknown), one plain sentence says why. Retry stays.
//               Mock-local markup: the chip has no such state yet. Classes copy the shipped chip.
// The setup prompt itself is the shipped `WorktreeInitScriptPrompt`, unchanged (see Locate).
// See change: worktree-init-confirm-over-ws (design D6, D7, D9).
import { FolderActionBanner } from "@app/components/folder/FolderActionBanner.tsx";
import type { WorktreeInitStatus } from "@app/lib/git/git-api.ts";
import { initStore, useInitRun } from "@app/lib/git/worktree-init-store.ts";
import { DashboardPage, locateSession } from "@locate/dashboard-page.tsx";
import { mdiReplay, mdiShieldAlertOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useEffect } from "react";

const CWD = "/Users/robson/Project/shop-web";
const UNTRUSTED = { hasHook: true, trusted: false } as WorktreeInitStatus;
const HOOK = { gate: "test ! -d node_modules", run: { type: "script", command: "bash scripts/setup-worktree.sh" } };

const REFUSALS = [
  { code: "not_operator", server: "this connection cannot approve setup scripts", title: "Script not approved", text: "This page can't approve scripts. Open the dashboard at its own address and try again." },
  { code: "confirm_timeout", server: "no answer from the dashboard", title: "Approval not confirmed", text: "The dashboard didn't answer, so your approval may not be saved. Your account may not be allowed to approve scripts. Retry checks it." },
  { code: "connection_lost", server: "connection closed", title: "Approval not confirmed", text: "The connection dropped before the dashboard answered. The script did not run. Retry checks whether your approval was saved." },
  { code: "trust_not_recorded", server: "trust not recorded: EACCES: permission denied", title: "Script not approved", text: "The dashboard couldn't save your approval. The script did not run." },
] as const;

// ---- Current: the shipped banner, store fed with the refusal -------------------------------------------

function ShippedRefused({ code, message }: { code: string; message: string }) {
  const cwd = `${CWD}#${code}`; // one store entry per state
  useEffect(() => {
    initStore.markFailed(cwd, code, message);
    return () => initStore.dismiss(cwd);
  }, [cwd, code, message]);
  return <FolderActionBanner cwd={cwd} status={UNTRUSTED} isProjectRoot />;
}

// ---- Proposed: same region, plain words ----------------------------------------------------------------

function RefusedBanner({ title, text, onRetry }: { title: string; text: string; onRetry?: () => void }) {
  return (
    <div
      role="region"
      aria-label="Folder action"
      data-testid="approval-refused"
      className="mt-1 flex w-full items-center gap-2 rounded-lg border border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] px-2.5 py-1.5 text-[var(--severity-error-fg)]"
    >
      <div className="flex w-full max-w-[460px] flex-col gap-1">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-1.5 text-[12px]">
            <Icon path={mdiShieldAlertOutline} size={0.6} className="shrink-0" />
            <span className="font-semibold">{title}</span>
          </div>
          <div className="text-[12px] text-[var(--text-secondary)] [overflow-wrap:anywhere]">{text}</div>
        </div>
        <div>
          <button
            type="button"
            onClick={onRetry}
            data-testid="approval-retry"
            className="focus-ring inline-flex items-center gap-1 rounded border border-current px-2 py-0.5 text-[12px] font-semibold tap-target hover:bg-current/10"
          >
            <Icon path={mdiReplay} size={0.5} className="shrink-0" />
            Retry
          </button>
        </div>
      </div>
    </div>
  );
}

/** The shipped banner until the approval is refused, then the proposed state. */
function LiveBanner({ cwd }: { cwd: string }) {
  const run = useInitRun(cwd);
  // Every loop starts untrusted: the store outlives the pane.
  useEffect(() => () => initStore.dismiss(cwd), [cwd]);
  const refusal = run?.phase === "failed" ? REFUSALS.find((r) => r.code === run.code) : undefined;
  if (refusal) return <RefusedBanner title={refusal.title} text={refusal.text} onRetry={() => initStore.dismiss(cwd)} />;
  return <FolderActionBanner cwd={cwd} status={UNTRUSTED} isProjectRoot />;
}

const States = ({ children }: { children: ReactNode }) => <div className="flex flex-col gap-3 bg-[var(--bg-secondary)] p-3">{children}</div>;

// The run answers `init_untrusted` (opens the prompt); the approval is refused. The shipped client still
// approves over HTTP, so the refusal is answered there; the change moves it to the WebSocket.
const fixtures = (): Fixtures => ({
  http: {
    "GET /api/plugins/blackhole/status": () => ({ installed: false }),
    "POST /api/git/worktree/init": (r) =>
      (r.json() as { confirmHash?: string }).confirmHash
        ? { success: false, code: "not_operator", error: REFUSALS[0].server }
        : { success: false, code: "init_untrusted", data: { hook: HOOK, hash: "9c41e07ab2d8" } },
  },
});

const mock: Mock = {
  title: "Folder banner - setup script approval refused",
  category: "Folders",
  change: "worktree-init-confirm-over-ws",
  locate: {
    page: (
      <DashboardPage
        sessions={[locateSession("s-cart", "Fix flaky cart test", CWD), locateSession("s-lint", "Biome ratchet cleanup", CWD)]}
        part={null}
        folderSection={(cwd) => <LiveBanner cwd={cwd} />}
      />
    ),
    fixtures,
    script: [
      { say: "Review the folder's script", target: "worktree-init-btn", act: "click", expect: "hook-dialog" },
      { say: "Approve for this session", target: "hook-session", act: "click", expect: "approval-refused" },
      { say: "the refused approval", target: "approval-refused", act: "spot" },
    ],
  },
  frames: [
    {
      title: "Folder banner - the four refusals",
      why: "Nothing ran, so 'Init failed' plus a raw code misleads; say what happened and what to do.",
      width: 300,
      current: (
        <States>
          {REFUSALS.map((r, i) => (
            <Issue key={r.code} n={i + 1} tip="Raw code, wrong cause" block>
              <ShippedRefused code={r.code} message={r.server} />
            </Issue>
          ))}
        </States>
      ),
      proposed: (
        <States>
          {REFUSALS.map((r, i) => (
            <Fix key={r.code} n={i + 1} tip="Plain reason and next step" block>
              <RefusedBanner title={r.title} text={r.text} />
            </Fix>
          ))}
        </States>
      ),
    },
  ],
};
export default mock;
