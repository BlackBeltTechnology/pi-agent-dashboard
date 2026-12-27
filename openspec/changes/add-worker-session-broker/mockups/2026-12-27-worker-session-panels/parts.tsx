// Panels of a delegated session: files, terminal, preview, continue, force kill. The file tree, session header and
// session cards are the shipped components; pane chrome uses the classes of EditorPane.tsx.
import { EditorFileTree } from "@app/components/editor-pane/EditorFileTree.tsx";
import { SessionHeader } from "@app/components/session/SessionHeader.tsx";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { BTN, BTN_PRIMARY } from "@app/components/settings/kit/index.ts";
import { createInitialState } from "@app/lib/chat/event-reducer.ts";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { createSlotRegistry, PluginContextProvider } from "@rt/host.ts";
import { UiPrimitiveProvider } from "@rt/index.ts";
import { SettingsNotice } from "@rt/settings-fields.tsx";
import { mdiCloudOffOutline, mdiConsoleLine, mdiFileOutline, mdiServerNetwork, mdiWeb } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue } from "mock-site/kit";
import { type ReactNode, useMemo, useState } from "react";

// The real cwd is "worker:<worker>/<task>"; the shipped tree throws on it today (fileKind), which this change fixes.
const CWD = "/task";
const TREE: Record<string, { name: string; isDir: boolean }[]> = {
  ".": [{ name: "docs", isDir: true }, { name: "packages", isDir: true }, { name: "AGENTS.md", isDir: false }, { name: "package.json", isDir: false }],
  packages: [{ name: "extension", isDir: true }, { name: "server", isDir: true }],
};
export const treeFixtures = (): Fixtures => ({ http: {
  "GET /api/file/tree": (r) => ({ success: true, data: { entries: TREE[r.url.searchParams.get("path") || "."] ?? [] } }),
  "GET /api/git/head": () => ({ success: true, data: { branch: "pi/t-7c1e04", detached: false, hasSubmodules: false } }),
} });

const primitives = createHostPrimitiveRegistry();
export function Shell({ children, h }: { children: ReactNode; h?: number }) {
  const registry = useMemo(() => createSlotRegistry(), []);
  return (
    <UiPrimitiveProvider value={primitives}><ThemeProvider><PluginContextProvider registry={registry} sessions={[]}>
      <div style={{ height: h }} className="flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]">{children}</div>
    </PluginContextProvider></ThemeProvider></UiPrimitiveProvider>
  );
}
const R = ({ n, tip, block = true, children }: { n?: string; tip: string; block?: boolean; children: ReactNode }) => (n ? <Fix n={n} tip={tip} block={block}>{children}</Fix> : <>{children}</>);

function Tab({ icon, label, active, onClick, testId }: { icon: string; label: string; active?: boolean; onClick?: () => void; testId?: string }) {
  return (
    <button type="button" role="tab" aria-selected={!!active} onClick={onClick} data-testid={testId}
      className={`focus-ring inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-t px-3 text-xs sm:min-h-[32px] ${active ? "bg-[var(--bg-primary)] text-[var(--text-primary)]" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>
      <Icon path={icon} size={0.55} aria-hidden /> {label}
    </button>
  );
}
const CODE = `export function reconnectDelay(attempt: number): number {
  const base = Math.min(30_000, 500 * 2 ** attempt);
  return base / 2 + Math.random() * (base / 2);
}`;

type View = "file" | "terminal" | "preview";
export type PaneState = "ok" | "today" | "offline" | "old";

function Unavailable({ state }: { state: "offline" | "old" }) {
  const off = state === "offline";
  return (
    <div role="status" data-testid="worker-unavailable" className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
      <Icon path={off ? mdiCloudOffOutline : mdiServerNetwork} size={1} className="text-[var(--text-secondary)]" aria-hidden />
      <p className="text-[13px] font-semibold">{off ? "node-5 is offline" : "node-5 needs an update"}</p>
      <p className="max-w-[340px] text-[12px] text-[var(--text-secondary)]">{off ? "The session keeps running there. Files, terminals and previews come back when it reconnects." : "Its worker version can run sessions, but can't show files, terminals or previews."}</p>
      {off ? <button type="button" className={BTN}>Try again</button> : null}
    </div>
  );
}

export function Pane({ state = "ok", start = "file", ring, narrow }: { state?: PaneState; start?: View; ring?: string; narrow?: boolean }) {
  const [view, setView] = useState<View>(start);
  const [open, setOpen] = useState(["packages"]);
  if (state === "today") {
    return (
      <div className="flex flex-1 items-center justify-center p-6" data-testid="pane-today">
        <Issue n={ring ?? "1"} tip="No panels on a worker session" block><p className="p-3 text-[12px] text-[var(--text-secondary)]">Files, terminal and preview are hidden for this session.</p></Issue>
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="worker-pane">
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--border-primary)] bg-[var(--bg-secondary)] px-2" role="tablist" aria-label="Open tabs">
        <Tab icon={mdiFileOutline} label="reconnect.ts" active={view === "file"} onClick={() => setView("file")} testId="tab-file" />
        <Tab icon={mdiConsoleLine} label="Terminal on node-5" active={view === "terminal"} onClick={() => setView("terminal")} testId="tab-terminal" />
        <Tab icon={mdiWeb} label="Port 5173 on node-5" active={view === "preview"} onClick={() => setView("preview")} testId="tab-preview" />
      </div>
      {state !== "ok" ? <R n={ring ? `${ring}a` : undefined} tip="Says why and what happens next"><div className="flex min-h-[260px] flex-1 flex-col"><Unavailable state={state} /></div></R> : (
        <div className="flex min-h-0 flex-1">
          {narrow ? null : (
            <div className="w-[210px] shrink-0 overflow-y-auto border-r border-[var(--border-primary)] bg-[var(--bg-secondary)]">
              <R n={ring ? `${ring}a` : undefined} tip="The worker's files, same tree">
                <EditorFileTree cwd={CWD} treeOpenRoots={open} onToggleRoot={(p) => setOpen((o) => (o.includes(p) ? o.filter((x) => x !== p) : [...o, p]))} onOpenFile={() => setView("file")} activePath={null} sessionOnly />
              </R>
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col">
            {view === "file" ? (
              <>
                <R n={ring ? `${ring}b` : undefined} tip="Read-only is said once"><div className="flex items-center gap-2 border-b border-[var(--border-secondary)] px-3 py-1.5 text-[12px] text-[var(--text-secondary)]"><span className="min-w-0 truncate font-mono text-[var(--text-primary)]">packages/extension/src/reconnect.ts</span><span className="ml-auto shrink-0">Read-only, on node-5</span></div></R>
                <pre className="flex-1 overflow-auto p-3 font-mono text-[12px]">{CODE}</pre>
              </>
            ) : view === "terminal" ? (
              <div className="flex flex-1 flex-col" data-testid="worker-terminal">
                <pre className="flex-1 overflow-auto p-3 font-mono text-[12px]">{"pi@t-7c1e04:~/task$ npm test -- reconnect\n Test Files  1 passed (1)\n      Tests  14 passed (14)\npi@t-7c1e04:~/task$ "}</pre>
                <p className="border-t border-[var(--border-secondary)] px-3 py-1.5 text-[12px] text-[var(--text-secondary)]">The agent can read what you type here. Don't enter passwords.</p>
              </div>
            ) : (
              <div className="flex flex-1 flex-col" data-testid="worker-preview">
                <div className="flex items-center gap-2 border-b border-[var(--border-secondary)] px-3 py-1.5 text-[12px]"><span className="rounded border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 py-1 font-mono">127.0.0.1:5173</span><span className="text-[var(--text-secondary)]">inside the session's container on node-5</span></div>
                <div className="flex flex-1 items-center justify-center text-[13px] text-[var(--text-secondary)]">Your app's page</div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Ended session: Continue ──────────────────────────────────────────────────
export function EndedHeader({ session, proposed }: { session: DashboardSession; proposed?: boolean }) {
  const state = useMemo(() => createInitialState(), []);
  // The shipped header hides Resume / Fork for a remote origin; the change lifts that for delegated sessions.
  const s = proposed ? ({ ...session, originDeviceId: undefined } as DashboardSession) : session;
  return <SessionHeader session={s} state={state} onResume={() => {}} />;
}
const Card = ({ children }: { children: ReactNode }) => <div role="dialog" aria-modal="true" className="w-full max-w-[440px] rounded-xl border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 shadow-lg">{children}</div>;
const P = ({ children }: { children: ReactNode }) => <p className="mt-2 text-[13px] text-[var(--text-secondary)]">{children}</p>;

export function LeftoverDialog() {
  return (
    <Card>
      <h2 className="text-[15px] font-semibold">Continue without 2 unsaved files?</h2>
      <P>The agent left changes on node-5 that it never committed. A continued session starts from its last commit and doesn't have them.</P>
      <ul className="mt-2 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-3 py-2 font-mono text-[12px]"><li>packages/extension/src/reconnect.ts</li><li>notes/todo.md</li></ul>
      <P>They stay on node-5 until you discard them.</P>
      <div className="mt-4 flex flex-wrap justify-end gap-2"><button type="button" className={BTN}>Cancel</button><button type="button" className={BTN_PRIMARY}>Continue without them</button></div>
    </Card>
  );
}
export function OtherWorkerDialog() {
  return (
    <Card>
      <h2 className="text-[15px] font-semibold">node-5 is offline</h2>
      <P>You can continue on another worker. The project and this conversation are then sent to that machine.</P>
      <div className="mt-4 flex flex-wrap justify-end gap-2"><button type="button" className={BTN}>Cancel</button><button type="button" className={BTN_PRIMARY}>Continue on another worker</button></div>
    </Card>
  );
}
export function KillNotices() {
  return (
    <div className="flex flex-col gap-3">
      <SettingsNotice tone="info">Stopping on node-5. The agent's commits are being returned first.</SettingsNotice>
      <SettingsNotice tone="warning">node-5 hasn't confirmed the stop. It may still be running there. It is stopped as soon as the worker answers.</SettingsNotice>
    </div>
  );
}
