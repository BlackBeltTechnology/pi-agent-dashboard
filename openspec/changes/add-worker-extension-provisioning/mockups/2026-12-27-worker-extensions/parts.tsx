// New parts of add-worker-extension-provisioning: the extension summary and list for a worker target, the setup step on
// the pending card and the "missing" line on a session card. Injected next to shipped components.
import { PlaceholderSessionCard } from "@app/components/session/PlaceholderSessionCard.tsx";
import { BTN, Switch } from "@app/components/settings/kit/index.ts";
import { SettingsNotice } from "@rt/settings-fields.tsx";
import { mdiAlertOutline, mdiChevronDown, mdiPuzzleOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix } from "mock-site/kit";
import { type ReactNode, useState } from "react";
import { Inject } from "./core.tsx";

interface Ext { id: string; name: string; from: string; why?: string; required?: boolean }
const PROJECT: Ext[] = [
  { id: "kb", name: "kb", from: "in this project", required: true },
  { id: "eng-disciplines", name: "eng-disciplines", from: "in this project" },
  { id: "openspec-pipeline", name: "openspec-pipeline", from: "in this project" },
];
const PERSONAL: Ext[] = [
  { id: "context-mode", name: "context-mode 2.2.25", from: "npm" },
  { id: "pi-web-access", name: "pi-web-access 0.49.0", from: "npm" },
  { id: "pi-flows", name: "pi-flows", from: "other repository" },
  { id: "skill-search", name: "skill-search", from: "personal folder" },
];
const LEFT: Ext[] = [
  { id: "mail", name: "mail-tools", from: "npm", why: "Works on macOS only" },
  { id: "jira", name: "jira-notes", from: "personal folder", why: "Its config.json contains a secret, so that file stays here" },
];
const TXT = "text-[12px] text-[var(--text-secondary)]";
const Head = ({ children }: { children: ReactNode }) => <h5 className="pb-1 pt-3 text-[12px] font-semibold text-[var(--text-secondary)]">{children}</h5>;

function Line({ e, off, onToggle }: { e: Ext; off?: boolean; onToggle?: () => void }) {
  return (
    <li className="flex min-h-[44px] items-center gap-3 py-1 sm:min-h-[36px]">
      <span className="min-w-0 flex-1">
        <span className={`block break-words text-[13px] font-semibold ${off ? "text-[var(--text-secondary)]" : "text-[var(--text-primary)]"}`}>{e.name}</span>
        <span className={`block break-words ${TXT}`}>{e.why ?? (off ? "Switched off for this project" : e.from)}</span>
      </span>
      {onToggle ? <Switch checked={!off} onChange={onToggle} label={`Use ${e.name} on the worker`} testId={`ext-${e.id}`} /> : null}
    </li>
  );
}

export function ExtensionSummary({ open: start = false, blocked, onWithout, ring }: { open?: boolean; blocked?: boolean; onWithout?: () => void; ring?: string }) {
  const [open, setOpen] = useState(start);
  const [off, setOff] = useState<string[]>([]);
  const flip = (id: string) => setOff((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));
  const R = ({ n, tip, children }: { n: string; tip: string; children: ReactNode }) => (ring ? <Fix n={`${ring}${n}`} tip={tip} block>{children}</Fix> : <>{children}</>);
  const all = [...PROJECT, ...PERSONAL];
  const flows = !off.includes("pi-flows");
  const count = all.length - off.length;
  return (
    <div className="mt-3 border-t border-[var(--border-secondary)] pt-3" data-testid="ext-summary">
      {R({ n: "a", tip: "One line, details on request", children: (
        <div className="flex items-center gap-2">
          <Icon path={mdiPuzzleOutline} size={0.65} className="shrink-0 text-[var(--text-secondary)]" aria-hidden />
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
          <span className="text-[13px] font-semibold text-[var(--text-primary)]">{count} extensions on the worker</span>
          <span className={TXT}>{LEFT.length} left out{off.length ? `, ${off.length} switched off` : ""}</span>
          </span>
          <button type="button" aria-expanded={open} aria-controls="ext-list" onClick={() => setOpen(!open)} data-testid="ext-toggle"
            className="focus-ring inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-md px-2 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] sm:min-h-[28px]">
            {open ? "Hide" : "Show all"} <Icon path={mdiChevronDown} size={0.6} className={open ? "rotate-180" : ""} aria-hidden />
          </button>
        </div>
      ) })}
      {flows ? R({ n: "b", tip: "Other repositories are named", children: (
        <p className={`mt-1 ${TXT}`} data-testid="ext-also-sent"><span className="font-semibold text-[var(--text-primary)]">Also sent: pi-flows</span>, the whole repository with 3 uncommitted files, because an extension lives there. Ignored files and files with secrets stay here.</p>
      ) }) : null}
      {blocked ? (
        <div className="mt-3" data-testid="ext-blocked">
          {R({ n: "c", tip: "Before the start, with two ways out", children: (
            <SettingsNotice tone="warning">
              <p>kb needs this project's setup script, and that script isn't trusted yet.</p>
              <div className="mt-2 flex flex-wrap gap-2"><button type="button" className={BTN}>Review the script</button><button type="button" className={BTN} onClick={() => { flip("kb"); onWithout?.(); }} data-testid="ext-without">Start without kb</button></div>
            </SettingsNotice>
          ) })}
        </div>
      ) : null}
      {open ? (
        <div id="ext-list" data-testid="ext-list" className="mt-1 max-h-[300px] overflow-y-auto pr-1">
          <Head>From this project</Head>
          <ul className="divide-y divide-[var(--border-subtle)]">{PROJECT.map((e) => <Line key={e.id} e={e} off={off.includes(e.id)} onToggle={() => flip(e.id)} />)}</ul>
          <Head>Your own</Head>
          <ul className="divide-y divide-[var(--border-subtle)]">{PERSONAL.map((e) => <Line key={e.id} e={e} off={off.includes(e.id)} onToggle={() => flip(e.id)} />)}</ul>
          <Head>Left out</Head>
          <ul className="divide-y divide-[var(--border-subtle)]" data-testid="ext-left">{LEFT.map((e) => <Line key={e.id} e={e} />)}</ul>
        </div>
      ) : null}
    </div>
  );
}

// ── Cards ────────────────────────────────────────────────────────────────────
const START = '[data-testid="placeholder-session-card"] > :nth-child(3)';
/** The shipped pending card; its last line names the step instead of "Starting new session…". */
export function SetupCard({ proposed }: { proposed?: boolean }) {
  return (
    <>
      {proposed ? <style>{`${START}{display:none}[data-testid="placeholder-session-card"]{animation:none}`}</style> : null}
      <PlaceholderSessionCard />
      {proposed ? <Inject anchor='[data-testid="placeholder-session-card"]' where="append"><p className={TXT} role="status">Setting up on node-5</p><p className="text-[12px] text-[var(--text-primary)]">Project setup script, 1 min 12 s</p></Inject> : null}
    </>
  );
}

export function CardLine({ session, children, warn, ring, tip }: { session: string; children: ReactNode; warn?: boolean; ring?: string; tip?: string }) {
  const line = (
    <p className={`flex items-start gap-1 px-1 text-[12px] ${warn ? "text-[var(--severity-warning-fg)]" : "text-[var(--text-secondary)]"}`}>
      {warn ? <Icon path={mdiAlertOutline} size={0.55} className="mt-px shrink-0" aria-hidden /> : null}<span>{children}</span>
    </p>
  );
  return <Inject anchor={`[data-session-id="${session}"]`} where="append" className="pt-1">{ring ? <Fix n={ring} tip={tip ?? ""} block>{line}</Fix> : line}</Inject>;
}
