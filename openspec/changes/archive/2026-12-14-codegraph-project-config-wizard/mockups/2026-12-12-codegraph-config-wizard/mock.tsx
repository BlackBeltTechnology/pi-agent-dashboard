// Code graph panel: project config wizard + new states. Markup mirrors CodegraphFolderPanel classes/tokens.
import { MobileProvider } from "@app/hooks/useMobile.tsx";
import { DashboardPage, locateSession } from "@locate/dashboard-page.tsx";
import { Fix, type Mock, Issue } from "mock-site/kit";
import { useState, type ReactNode } from "react";
import { useLocation } from "wouter";

const BTN = "inline-flex items-center gap-1.5 rounded-md border px-3 h-8 text-xs font-medium border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer";
const BTN_PRIMARY = "inline-flex items-center gap-1.5 rounded-md border px-3 h-8 text-xs font-medium tint-action-blue cursor-pointer";
const PILL = "inline-flex items-center gap-1 rounded-full border px-2 py-px text-[11px] font-semibold whitespace-nowrap";
const TONE = {
  ok: "border-[var(--severity-success-border)] bg-[var(--severity-success-bg)] text-[var(--severity-success-fg)]",
  warn: "border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]",
  err: "border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] text-[var(--severity-error-fg)]",
  info: "border-[var(--severity-info-border)] bg-[var(--severity-info-bg)] text-[var(--severity-info-fg)]",
} as const;
const SEC = "px-4 py-3 border-b border-[var(--border-subtle)]";
const SEC_H = "text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)] mb-2";
const FIELD = "w-full rounded-md border border-[var(--border-secondary)] bg-[var(--bg-primary)] px-2 py-1 font-mono text-xs text-[var(--text-primary)] min-h-[64px]";

const Shell = ({ children }: { children: ReactNode }) => (
  <div data-testid="codegraph-wizard" className="flex flex-col rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] overflow-hidden">
    <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center gap-2">
      <span className="text-sm font-semibold text-[var(--text-primary)]">Code graph</span>
      <span className="text-xs text-[var(--text-secondary)] truncate">~/work/web-app</span>
    </div>
    {children}
  </div>
);
const Pill = ({ tone, children }: { tone: keyof typeof TONE; children: ReactNode }) => <span className={`${PILL} ${TONE[tone]}`}>{children}</span>;

// ---- current: the only choice is "Initialize index" ----
const Current = () => (
  <Shell>
    <div className={SEC}><Pill tone="warn">not indexed</Pill></div>
    <div className={SEC + " text-xs text-[var(--text-secondary)]"}>
      <Issue n={1} tip="No way to choose what is indexed: everything not gitignored goes in">
        Everything in the folder that git does not ignore will be indexed.
      </Issue>
    </div>
    <div className="px-4 py-3 flex gap-2"><button type="button" className={BTN_PRIMARY}>Initialize index</button></div>
  </Shell>
);

// ---- proposed wizard ----
const presets = ["Node / TypeScript", "Python", "Monorepo", "Empty"];
const rows: [string, number, boolean][] = [
  ["packages/", 9696, true], ["tests/", 646, true], ["scripts/", 268, true],
  ["openspec/changes/", 1423, false], ["mockups/", 10, false], ["spike/", 22, false],
];
function Wizard({ state }: { state: "edit" | "saving" }) {
  const [preset, setPreset] = useState("Node / TypeScript");
  return (
    <Shell>
      <div className={SEC}>
        <div className={SEC_H}>1 · Starting point</div>
        <Fix n={1} tip="Presets from the stack project-init detects">
          <div role="radiogroup" aria-label="Preset" className="flex flex-wrap gap-2">
            {presets.map((p) => (
              <button key={p} type="button" role="radio" aria-checked={p === preset} onClick={() => setPreset(p)} className={p === preset ? BTN_PRIMARY : BTN}>{p}</button>
            ))}
          </div>
        </Fix>
        <p className="mt-2 text-[11px] text-[var(--text-secondary)]">Detected: pnpm workspace. Saved to <span className="font-mono">codegraph.json</span> in the repo.</p>
      </div>
      <div className={SEC}>
        <div className={SEC_H}>2 · What gets indexed</div>
        <Fix n={2} tip="Approximate dry-scan counts update as you edit" block>
          <table className="w-full text-xs">
            <thead><tr className="text-left text-[var(--text-secondary)]"><th className="font-medium">Folder</th><th className="font-medium text-right">Files (approx.)</th><th className="font-medium text-right">Status</th></tr></thead>
            <tbody>
              {rows.map(([f, n, on]) => (
                <tr key={f} className="border-t border-[var(--border-subtle)] text-[var(--text-primary)]">
                  <td className="py-1 font-mono">{f}</td>
                  <td className="py-1 text-right tabular-nums">{on ? n.toLocaleString() : "0"}</td>
                  <td className="py-1 text-right"><Pill tone={on ? "ok" : "info"}>{on ? "indexed" : "excluded"}</Pill></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Fix>
        <p className="mt-2 text-[11px] text-[var(--text-secondary)]" aria-live="polite">≈ 10,700 files (approximate; exact count after indexing) · gitignored files are skipped unless listed under Include</p>
      </div>
      <div className={SEC}>
        <div className={SEC_H}>3 · Edit patterns</div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {[["Exclude", "openspec/changes/\nmockups/\nspike/"], ["Include (override gitignore)", ""], ["Deprioritize", "scripts/\nqa/\ndocker/"]].map(([l, v]) => (
            <label key={l} className="flex flex-col gap-1 text-[11px] text-[var(--text-secondary)]">{l}
              <textarea className={FIELD} defaultValue={v} aria-label={l} />
            </label>
          ))}
        </div>
      </div>
      <div className="px-4 py-3 bg-[var(--bg-secondary)] flex flex-wrap items-center gap-2">
        <button type="button" className={BTN_PRIMARY} disabled={state === "saving"}>{state === "saving" ? "Saving…" : "Save and index"}</button>
        <span className="ml-auto text-xs text-[var(--text-secondary)]">Cancel</span>
      </div>
    </Shell>
  );
}

// ---- pill states (steps) ----
const StateCard = ({ pill, detail, actions }: { pill: ReactNode; detail: string; actions: ReactNode }) => (
  <Shell>
    <div className={SEC}><Fix n={1} tip="Distinct word + action per state, never colour alone">{pill}</Fix></div>
    <div role="status" className={SEC + " text-xs text-[var(--text-secondary)]"}>{detail}</div>
    <div className="px-4 py-3 flex gap-2">{actions}</div>
  </Shell>
);

const Page = ({ w }: { w?: boolean }) => <div className={w ? "" : "min-w-[520px]"}><Wizard state="edit" /></div>;

const CWD = "/Users/robson/Project/pi-agent-dashboard";
const SESSIONS = [locateSession("s-main", "Code graph setup", CWD), locateSession("s-docs", "Docs refresh", CWD)];
const Entry = () => {
  const [, navigate] = useLocation();
  return (
    <button type="button" data-testid="folder-codegraph-open" onClick={() => navigate(`/folder/${encodeURIComponent(CWD)}/codegraph`)} className={`${PILL} ${TONE.warn}`}>Code graph · set up</button>
  );
};
const Overlay = () => <div className="p-4 max-w-[760px]"><Wizard state="edit" /></div>;

const mock: Mock = {
  locate: {
    width: 1200,
    height: 760,
    page: <DashboardPage sessions={SESSIONS} part={<div />} folderSection={() => <Entry />} overlay={{ path: "/folder/:cwd/codegraph", part: <Overlay /> }} />,
    script: [
      { say: "Click the folder's Code graph pill", target: "folder-codegraph-open", act: "click", expect: "codegraph-wizard" },
      { say: "the setup wizard", target: "codegraph-wizard", act: "spot" },
    ],
    phone: {
      page: <MobileProvider><DashboardPage phone sessions={SESSIONS} part={<div />} folderSection={() => <Entry />} overlay={{ path: "/folder/:cwd/codegraph", part: <Overlay /> }} /></MobileProvider>,
      script: [
        { say: "Tap the folder's Code graph pill", target: "folder-codegraph-open", act: "click", expect: "codegraph-wizard" },
        { say: "the setup wizard", target: "codegraph-wizard", act: "spot" },
      ],
    },
  },
  title: "Code graph - project config wizard",
  category: "Code graph",
  change: "codegraph-project-config-wizard",
  frames: [
    { title: "Wizard - desktop", width: 720, why: "Choose a preset, see what would be indexed, edit patterns, then save: no blind first index.",
      current: <Current />, proposed: <Page /> },
    { title: "Wizard - phone", phone: true, why: "Same steps stacked; pattern fields go single column.",
      current: <Current />, proposed: <Page w /> },
    { title: "New states", width: 460, why: "Set-up is a hint, not a hold; waiting on another writer is not a failure; failures carry their cause.",
      steps: [
        { label: "set-up hint", proposed: <StateCard pill={<><Pill tone="ok">indexed</Pill> <Pill tone="info">set up</Pill></>} detail="Indexing with built-in defaults. Choose what to index to trim noise." actions={<button type="button" className={BTN_PRIMARY}>Set up</button>} /> },
        { label: "busy", proposed: <StateCard pill={<Pill tone="info">busy · pid 48213</Pill>} detail="Another session is indexing this folder. Waiting for it to finish." actions={<button type="button" className={BTN}>Retry now</button>} /> },
        { label: "failed", proposed: <StateCard pill={<Pill tone="err">index failed</Pill>} detail="Rebuild failed: codegraph index exited 1 · SQLITE_CORRUPT: database disk image is malformed (2 failures)" actions={<><button type="button" className={BTN_PRIMARY}>Retry</button><button type="button" className={BTN}>Reconfigure</button></>} /> },
      ] },
  ],
};
export default mock;
