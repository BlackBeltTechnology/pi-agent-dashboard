// Security prompts: every prompt the naive walkthrough hit, redrawn in plain words with its protection kept.
// Audit F1 (locked first load, dead end), F5 (pre-checked trust box that re-checks itself; init hook asked on any
// folder and worded "gate: false / command: true"); audit §4 friction table; ui-plan §7.
// Current = the REAL Access page (grants, prompts log, YOLO, pi trust, path gate) as the closest real surface; the
// transient dialogs themselves cannot be rendered without a live server, so their Current side is omitted.
//
// Feature map (old prompt -> now):
//   Local-proof banner + "Failed to load settings" .... full page "Open on this computer": Copy command, auto-unlock, Why?, expired copy (proof still required)
//   Add folder: pre-checked "Also trust this folder in pi" -> "Trust this folder", OFF every time the dialog opens, plain words on what it widens, never re-checks
//   "Run worktree-init hook? gate: false / command: true" .... only when a script exists: what runs, where from, Show script; Run once / Always for this folder / Don't run
//   Per-path access prompt ............................... one prompt for the project root; "This project" remembered; "Stop asking" has a visible timer
//   Sudo / vault modal ................................... password + "Remember for" a bounded window
//   Protection kept: proof cookie, capability nonce, hook trust, bounded sudo window, no always-on bypass.
import { BTN, BTN_PRIMARY, ItemRow, NextPhone, NextSettings, OptionCard, PageHeader, Row, Section, Select, Switch, TextInput } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsCopyButton, SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import { mdiCheckCircle, mdiChevronDown, mdiChevronRight, mdiFolderOutline, mdiLoading, mdiLock, mdiTimerSandEmpty } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";

const fixtures = (): Fixtures => ({
  har,
});
const H = 820;
const stage = (h: number, n: ReactNode) => <div className="relative" style={{ height: h }}>{n}</div>;
const ROOT = "~/Projects/Pi-Packages/pi-agent-dashboard";

// ---------------------------------------------------------------------------------------------
// Modal shell (pattern of _locate/add-provider.tsx: absolute inset-0 backdrop over a positioned page)
// ---------------------------------------------------------------------------------------------
function Modal({ title, children, footer, fixed = false, testId, label }: { title: string; children: ReactNode; footer: ReactNode; fixed?: boolean; testId?: string; label?: string }) {
  return (
    <div className={`${fixed ? "fixed" : "absolute"} inset-0 z-10 flex items-center justify-center bg-[var(--bg-primary)]/80 p-3`} data-testid={testId}>
      <div role="dialog" aria-modal="true" aria-label={label ?? title} className="flex max-h-full w-full max-w-[460px] flex-col rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] shadow-lg">
        <h3 className="px-4 pt-4 text-base font-semibold text-[var(--text-primary)]">{title}</h3>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-4 py-3">{children}</div>
        <div className="flex flex-wrap justify-end gap-2 px-4 pb-4 pt-1">{footer}</div>
      </div>
    </div>
  );
}

const CODE = "rounded-md border border-[var(--border-secondary)] bg-[var(--bg-primary)] px-2.5 py-1.5 font-mono text-[12px] text-[var(--text-primary)] break-all";
function Disclosure({ label, children, open: o0 = false, testId }: { label: string; children: ReactNode; open?: boolean; testId?: string }) {
  const [open, setOpen] = useState(o0);
  return (
    <div data-testid={testId}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="focus-ring inline-flex min-h-[32px] items-center gap-1 rounded text-[13px] font-semibold text-[var(--text-primary)]">
        <Icon path={open ? mdiChevronDown : mdiChevronRight} size={0.6} aria-hidden />{label}
      </button>
      {open && <div className="mt-1 text-[13px] text-[var(--text-secondary)]">{children}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Page behind the dialogs: a short Folder access stub so the shell is real and Cancel has somewhere to land.
// ---------------------------------------------------------------------------------------------
function Behind({ hook, hookState, onReview }: { hook?: boolean; hookState?: "waiting" | "once" | "always" | "never"; onReview?: () => void }) {
  return (
    <div>
      <PageHeader title="Folder access" description="What pi may touch without asking, and for how long." />
      <Section title="Folders pi can use · 2">
        <ItemRow icon={mdiFolderOutline} title="pi-agent-dashboard" meta="Read & edit" help={ROOT}
          status={hook && hookState === "waiting" ? <SettingsStatusPill tone="neutral">Setup script</SettingsStatusPill> : hook && hookState === "always" ? <SettingsStatusPill tone="success">Setup script runs</SettingsStatusPill> : undefined}
          action={hook && hookState === "waiting" ? <button type="button" className={BTN} data-testid="hook-review" onClick={onReview}>Review</button> : undefined}
          menu={[{ label: "Change to read only" }, { label: "Remove", danger: true }]} />
        <ItemRow icon={mdiFolderOutline} title="dotfiles" meta="Read & edit" help="~/dotfiles" menu={[{ label: "Change to read only" }, { label: "Remove", danger: true }]} />
      </Section>
    </div>
  );
}

function Shell({ overlay, children, saveBar }: { overlay?: ReactNode; children: ReactNode; saveBar?: undefined }) {
  return <NextSettings page="folder-access" setup={null} saveBar={saveBar} overlay={overlay} children={children} />;
}

// ---------------------------------------------------------------------------------------------
// 1. Lockout (F1): full page, replaces the banner + "Failed to load settings" dead end
// ---------------------------------------------------------------------------------------------
type LockPhase = "never" | "expired" | "unlocked";
function Lockout({ phase = "never", why: w0 = false, r = "" }: { phase?: LockPhase; why?: boolean; r?: string }) {
  const [why, setWhy] = useState(w0);
  return (
    <div className="flex h-full items-center justify-center overflow-y-auto bg-[var(--bg-primary)] p-6 text-[var(--text-primary)]" data-testid="lockout">
      <div className="w-full max-w-[520px]">
        <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-[var(--bg-tertiary)] text-[var(--accent-primary)]"><Icon path={mdiLock} size={1} aria-hidden /></div>
        <h1 className="text-xl font-semibold">Open the dashboard on this computer</h1>
        <p className="mt-1 text-[13px] text-[var(--text-secondary)]">Run this once in a terminal on the computer where pi runs.</p>
        {phase === "expired" && <div className="mt-4"><Fix n={`${r}1`} tip="Expired is not 'never allowed'" block><SettingsNotice tone="warning" testId="lock-expired">Your access expired. Run the command again.</SettingsNotice></Fix></div>}
        <div className="mt-4 rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-4">
          <Fix n={`${r}2`} tip="One command, one Copy button" block>
            <div className="flex items-center gap-3">
              <code className="min-w-0 flex-1 rounded-md bg-[var(--bg-primary)] px-3 py-2.5 font-mono text-[14px]">pi-dashboard open</code>
              <SettingsCopyButton text="pi-dashboard open" label="Copy command" testId="lock-copy" />
            </div>
          </Fix>
          <Fix n={`${r}5`} tip="Other browser: paste the printed link" block>
            <p data-testid="lock-other-browser" className="mt-3 text-[13px] text-[var(--text-secondary)]">Opened in another browser? Run the command, then paste the one-time link it prints into this browser.</p>
          </Fix>
          <Fix n={`${r}3`} tip="Unlocks itself, no refresh" block>
            <div role="status" data-testid="lock-wait" className={`mt-4 flex items-center gap-2 text-[13px] ${phase === "unlocked" ? "text-[var(--severity-success-fg)]" : "text-[var(--text-secondary)]"}`}>
              {phase === "unlocked"
                ? <><Icon path={mdiCheckCircle} size={0.7} aria-hidden />Unlocked. Opening setup…</>
                : <><Icon path={mdiLoading} size={0.7} aria-hidden className="animate-spin motion-reduce:animate-none" />Waiting. This page opens as soon as you run it.</>}
            </div>
          </Fix>
        </div>
        <div className="mt-3">
          <Fix n={`${r}4`} tip="The reason, one tap away" block>
            <button type="button" aria-expanded={why} data-testid="lock-why" onClick={() => setWhy(!why)} className="focus-ring inline-flex min-h-[32px] items-center gap-1 rounded text-[13px] font-semibold">
              <Icon path={why ? mdiChevronDown : mdiChevronRight} size={0.6} aria-hidden />Why do I need this?
            </button>
            {why && <p data-testid="lock-why-body" className="mt-1 text-[13px] text-[var(--text-secondary)]">pi can read and change your files. A program or web page on this computer could try to control it through this port. The command proves you are at this computer, so only this browser gets in.</p>}
          </Fix>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// 2. Add folder (F5): trust box OFF on every open
// ---------------------------------------------------------------------------------------------
function AddFolderDialog({ onClose, trust: t0 = false, fixed = false, r = "", added }: { onClose?: () => void; trust?: boolean; fixed?: boolean; r?: string; added?: () => void }) {
  const [trust, setTrust] = useState(t0);
  return (
    <Modal title="Add a folder" fixed={fixed} testId="add-folder-dialog" label="Add a folder"
      footer={<><button type="button" className={BTN} data-testid="add-folder-cancel" onClick={onClose}>Cancel</button><button type="button" className={BTN_PRIMARY} data-testid="add-folder-confirm" onClick={() => { added?.(); onClose?.(); }}>Add folder</button></>}>
      <Row stacked label="Folder" help="Pick the folder pi should work in. Subfolders are included.">
        <TextInput label="Folder" mono value={ROOT} />
      </Row>
      <Fix n={`${r}1`} tip="Off by default, never re-checks" block>
        <Row label="Trust this folder" testId="trust-row"
          help="Starts every extension and MCP server found in this folder and below, including ones added later. This is wider than the access above."
          note={trust ? "pi will run any extension or server in this folder. Turn this on only for code you wrote or reviewed." : "Off. pi asks before it starts anything it finds here."}
          noteTone={trust ? "warning" : "muted"}>
          <Switch checked={trust} onChange={setTrust} label="Trust this folder" />
        </Row>
      </Fix>
    </Modal>
  );
}

function AddFolderPage({ r, open0 = true, trust, fixed }: { r?: string; open0?: boolean; trust?: boolean; fixed?: boolean }) {
  const [open, setOpen] = useState(open0);
  const [done, setDone] = useState(false);
  return (
    <Shell overlay={open ? <AddFolderDialog r={r} trust={trust} fixed={fixed} onClose={() => setOpen(false)} added={() => setDone(true)} /> : undefined}>
      <Behind />
      {done && <SettingsNotice tone="success" testId="added-note">Added pi-agent-dashboard. pi is not trusted there.</SettingsNotice>}
    </Shell>
  );
}

// ---------------------------------------------------------------------------------------------
// 3. Init hook (F5): only when a script exists, plain words
// ---------------------------------------------------------------------------------------------
const SCRIPT = `#!/usr/bin/env bash
set -e
pnpm install --frozen-lockfile
cp ../.env.local .env.local
echo "worktree ready"`;
/** "Trust this folder" switch: off every time it shows, never re-checks. */
function TrustRow({ testId }: { testId: string }) {
  const [on, setOn] = useState(false);
  return (
    <Row label="Trust this folder" testId={testId} help="Starts every extension and MCP server found in this folder and below. This is wider than running the script."
      note={on ? "pi will run any extension or server in this folder. Turn this on only for code you wrote or reviewed." : "Off. pi asks before it starts anything it finds here."} noteTone={on ? "warning" : "muted"}>
      <Switch checked={on} onChange={setOn} label="Trust this folder" />
    </Row>
  );
}

function HookDialog({ showScript = false, onClose, onChoose, fixed = false, r = "" }: { showScript?: boolean; onClose?: () => void; onChoose?: (c: "once" | "always" | "never") => void; fixed?: boolean; r?: string }) {
  const pick = (c: "once" | "always" | "never") => { onChoose?.(c); onClose?.(); };
  return (
    <Modal title="Run this folder's setup script?" fixed={fixed} testId="hook-dialog" label="Run this folder's setup script?"
      footer={<>
        <button type="button" className={BTN} data-testid="hook-never" onClick={() => pick("never")}>Don't run</button>
        <button type="button" className={BTN} data-testid="hook-always" onClick={() => pick("always")}>Always for this folder</button>
        <button type="button" className={BTN_PRIMARY} data-testid="hook-once" onClick={() => pick("once")}>Run once</button>
      </>}>
      <p className="text-[13px] text-[var(--text-secondary)]">pi-agent-dashboard has a script that sets up each new worktree, a separate working copy of the project.</p>
      <Fix n={`${r}1`} tip="What runs, where it comes from" block>
        <dl className="flex flex-col gap-2 text-[13px]">
          <div><dt className="text-[12px] font-semibold text-[var(--text-secondary)]">What runs</dt><dd><code className={`${CODE} block`}>bash .pi/worktree-init.sh</code></dd></div>
          <div><dt className="text-[12px] font-semibold text-[var(--text-secondary)]">Where it comes from</dt><dd className="text-[var(--text-primary)]">This project's own files, not pi. <code className="font-mono text-[12px] break-all">{ROOT}/.pi/worktree-init.sh</code></dd></div>
          <div><dt className="text-[12px] font-semibold text-[var(--text-secondary)]">When</dt><dd className="text-[var(--text-primary)]">Each time you create a worktree.</dd></div>
        </dl>
      </Fix>
      <Fix n={`${r}2`} tip="Read it before you trust it" block>
        <Disclosure label="Show script" open={showScript} testId="hook-show"><pre className={`${CODE} whitespace-pre-wrap`} data-testid="hook-script">{SCRIPT}</pre></Disclosure>
      </Fix>
      <Fix n={`${r}3`} tip="The risk, in one line" block>
        <p className="text-[12px] text-[var(--severity-warning-fg)]">It runs as you and can change anything you can. Run it only if you trust this project.</p>
      </Fix>
      <Fix n={`${r}4`} tip="Trust is a separate switch, off" block>
        <TrustRow testId="hook-trust" />
      </Fix>
      <Fix n={`${r}5`} tip="Each button says how long it lasts" block>
        <dl data-testid="hook-durations" className="flex flex-col gap-1 text-[12px] text-[var(--text-secondary)]">
          <div><dt className="inline font-semibold text-[var(--text-primary)]">Run once: </dt><dd className="inline">runs it now, asks again next time.</dd></div>
          <div><dt className="inline font-semibold text-[var(--text-primary)]">Always for this folder: </dt><dd className="inline">runs it every time, until you change it in Folder settings.</dd></div>
          <div><dt className="inline font-semibold text-[var(--text-primary)]">Don't run: </dt><dd className="inline">skips it this time, asks again next time.</dd></div>
        </dl>
      </Fix>
    </Modal>
  );
}

function HookPage({ r, open0 = true, showScript, hook = true, state0 = "waiting", fixed }: { r?: string; open0?: boolean; showScript?: boolean; hook?: boolean; state0?: "waiting" | "once" | "always" | "never"; fixed?: boolean }) {
  const [open, setOpen] = useState(open0);
  const [state, setState] = useState(state0);
  return (
    <Shell overlay={open ? <HookDialog r={r} showScript={showScript} fixed={fixed} onClose={() => setOpen(false)} onChoose={setState} /> : undefined}>
      <Behind hook={hook} hookState={state} onReview={() => setOpen(true)} />
      {state === "always" && <SettingsNotice tone="success">The setup script runs for new worktrees here. Change this in Folder settings.</SettingsNotice>}
      {state === "never" && <SettingsNotice tone="info">Not run. Review it again any time.</SettingsNotice>}
    </Shell>
  );
}

// ---------------------------------------------------------------------------------------------
// 4. File access grant: one prompt for the project root, remembered per project, timer for "Stop asking"
// ---------------------------------------------------------------------------------------------
type Choice = "once" | "project" | "stop";
const JOINED = ["packages/shared/src/protocol.ts", "packages/shared/src/types.ts", "docs/architecture.md"];
const RUNG_PREFIX: Record<string, string> = { session: "packages/server/", shared: "packages/shared/", project: "", parent: "" };
const RUNG_PATH: Record<string, string> = { session: `${ROOT}/packages/server`, shared: `${ROOT}/packages/shared`, project: ROOT, parent: "~/Projects/Pi-Packages" };
const NOW = { h: 3, m: 12 }; // fixture clock: 3:12 PM
const endsAt = (mins: number) => { const t = NOW.h * 60 + NOW.m + mins; return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")} PM`; };
function GrantDialog({ choice: c0 = "project", why = false, fixed = false, r = "", onClose, paths = JOINED, rung0 = "project", yoloTrust = true, mins0 = "60" }: { choice?: Choice; why?: boolean; fixed?: boolean; r?: string; onClose?: () => void; paths?: string[]; rung0?: string; yoloTrust?: boolean; mins0?: string }) {
  const [choice, setChoice] = useState<Choice>(c0);
  const [mins, setMins] = useState(mins0);
  const [rung, setRung] = useState(rung0);
  const left = paths.filter((x) => !x.startsWith(RUNG_PREFIX[rung] ?? ""));
  return (
    <Modal title="Let pi work in pi-agent-dashboard?" fixed={fixed} testId="grant-dialog" label="Let pi work in pi-agent-dashboard?"
      footer={<><button type="button" className={BTN} data-testid="grant-deny" onClick={onClose}>Don't allow</button><button type="button" className={BTN_PRIMARY} data-testid="grant-allow" onClick={onClose}>Allow</button></>}>
      <p className="text-[13px] text-[var(--text-secondary)]">pi wants to read {paths.length === 1 ? "this path" : `these ${paths.length} paths`}. {paths.length === 1 ? "It is" : "They are"} outside the folder of this session, <code className="font-mono text-[12px] text-[var(--text-primary)]">packages/server</code>.</p>
      <Fix n={`${r}7`} tip="Every joined path is listed" block>
        <ul data-testid="grant-paths" className="flex flex-col gap-1">
          {paths.map((x) => <li key={x}><code className={`${CODE} block`}>{x}</code></li>)}
        </ul>
      </Fix>
      <Fix n={`${r}1`} tip="Whole project once, not file by file" block>
        <div role="radiogroup" aria-label="How long" className="flex flex-col gap-2">
          <OptionCard testId="grant-project" selected={choice === "project"} onSelect={() => setChoice("project")} title="This project" badge={<SettingsStatusPill tone="success">Recommended</SettingsStatusPill>}
            summary={<><code className="font-mono" data-testid="grant-project-path">{RUNG_PATH[rung]}</code> and below. Saved in <code className="font-mono" data-testid="grant-store">access-grants.json</code>.</>}
            details="pi can read and edit files in this folder and below. Other folders still ask. We remember this for the project." />
          <OptionCard testId="grant-once" selected={choice === "once"} onSelect={() => setChoice("once")} title="Just this once" summary={paths.length === 1 ? "Only this path, only now." : `Only the ${paths.length} paths listed, only now.`} />
          <OptionCard testId="grant-stop" selected={choice === "stop"} onSelect={() => setChoice("stop")} title="Stop asking for a while" summary="No file questions in this project until the timer ends." />
        </div>
      </Fix>
      <Fix n={`${r}2`} tip="Pick how wide, one step at a time" block>
        <Row stacked label="Folder" testId="grant-ladder" help="Start narrow. Each step up covers everything below it.">
          <Select label="Folder" width="w-full" value={rung} onChange={setRung} options={[
            { value: "session", label: "packages/server (this session)" },
            { value: "shared", label: "packages/shared" },
            { value: "project", label: `${ROOT} (project)` },
            { value: "parent", label: "~/Projects/Pi-Packages (parent)" },
          ]} />
        </Row>
        {left.length > 0 && left.length < paths.length && (
          <SettingsNotice tone="info" testId="grant-left">{left.join(", ")} is outside this folder. It asks again as its own prompt.</SettingsNotice>
        )}
      </Fix>
      <Fix n={`${r}3`} tip="Trust is a separate switch, off" block>
        <TrustRow testId="grant-trust" />
      </Fix>
      {choice === "stop" && (
        <Fix n={`${r}4`} tip="Stop asking never trusts the folder" block>
          {yoloTrust
            ? <SettingsNotice tone="warning" testId="grant-pi-trust">These folders are trusted in pi until it ends. Extensions and servers found there will run.</SettingsNotice>
            : <SettingsNotice tone="info" testId="grant-pi-trust">Stop asking does not trust this folder in pi. Extensions and servers found there still ask.</SettingsNotice>}
        </Fix>
      )}
      {choice === "stop" && (
        <Fix n={`${r}5`} tip="Timer is visible, always ends" block>
          <Row label="Stop asking for" testId="grant-timer" note={`Ends at ${endsAt(Number(mins))}. A countdown shows at the top of the session; Stop now ends it early.`} noteTone="warning"
            help="Applies to this project only. Sudo and other folders still ask.">
            <Select label="Duration" width="w-36" value={mins} onChange={setMins} options={[{ value: "15", label: "15 minutes" }, { value: "60", label: "1 hour" }] } />
          </Row>
        </Fix>
      )}
      <Fix n={`${r}6`} tip="The reason behind every prompt" block>
        <Disclosure label="Why am I seeing this?" open={why} testId="grant-why">pi only touches files you have let it use. Anything outside the session's own folder needs a yes. Choosing "This project" once means you won't be asked again for it.</Disclosure>
      </Fix>
    </Modal>
  );
}

/** Top of a running session while "Stop asking" is on: countdown pill + Stop now. */
function SessionBar({ left = "59:48" }: { left?: string }) {
  return (
    <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)]" data-testid="session-bar">
      <div className="flex min-h-[44px] flex-wrap items-center gap-2 px-3 py-1.5">
        <span className="text-[13px] font-semibold text-[var(--text-primary)]">Fix flaky reconnect test</span>
        <span className="text-[12px] text-[var(--text-secondary)]">pi-agent-dashboard</span>
        <span className="flex-1" />
        <SettingsStatusPill tone="warning"><Icon path={mdiTimerSandEmpty} size={0.5} aria-hidden className="mr-1 inline" /><span aria-hidden>Not asking · <span className="tabular-nums" data-testid="not-asking-time">{left}</span></span><span className="sr-only">{left} left before pi asks again</span></SettingsStatusPill>
        <button type="button" className={BTN} data-testid="stop-now">Stop now</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// 5. Sudo
// ---------------------------------------------------------------------------------------------
/** Fixture operator setting (sudoCredentialPrompt.cacheMinutes): choices never go past it. */
const CACHE_MINUTES = 5;
function SudoDialog({ wrong = false, remember: r0 = "5", fixed = false, r = "", onClose }: { wrong?: boolean; remember?: string; fixed?: boolean; r?: string; onClose?: () => void }) {
  const [remember, setRemember] = useState(r0);
  const ends = remember === "0" ? null : remember === "5" ? "3:47 PM" : remember === "15" ? "3:57 PM" : "4:42 PM";
  return (
    <Modal title="pi needs your password for sudo" fixed={fixed} testId="sudo-dialog" label="pi needs your password for sudo"
      footer={<><button type="button" className={BTN} data-testid="sudo-cancel" onClick={onClose}>Cancel</button><button type="button" className={BTN_PRIMARY} data-testid="sudo-run" onClick={onClose}>Run command</button></>}>
      <Fix n={`${r}1`} tip="Shows the exact command" block>
        <div><div className="mb-1 text-[12px] font-semibold text-[var(--text-secondary)]">pi wants to run</div><code className={`${CODE} block`}>sudo brew services restart postgresql@16</code></div>
      </Fix>
      <Row stacked label="Your Mac password" help="Kept on this computer and forgotten when the time below ends.">
        <input type="password" aria-label="Your Mac password" aria-invalid={wrong || undefined} defaultValue={wrong ? "••••••••" : ""} className="focus-ring min-h-[32px] w-full rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-[13px] text-[var(--text-primary)] aria-[invalid=true]:border-[var(--severity-error-border)]" />
        {wrong && <div role="alert" className="text-[12px] text-[var(--severity-error-fg)]">That password didn't work.</div>}
      </Row>
      <Fix n={`${r}2`} tip="Remember for a fixed window" block>
        <Row label="Remember for" testId="sudo-remember" help="Until then pi will not ask again for sudo. Longer windows follow the operator setting."
          note={ends ? `Ends at ${ends}. Ask again after that.` : "pi asks every time."} noteTone={ends ? "warning" : "muted"}>
          <Select label="Remember for" width="w-40" value={remember} onChange={setRemember} options={[{ value: "0", label: "Don't remember" }, { value: "5", label: "5 minutes" }, { value: "15", label: "15 minutes" }, { value: "60", label: "1 hour" }].filter((o) => Number(o.value) <= CACHE_MINUTES)} />
        </Row>
      </Fix>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------
// Frames
// ---------------------------------------------------------------------------------------------
const Page = ({ overlay }: { overlay: ReactNode }) => <Shell overlay={overlay}><Behind /></Shell>;

const currentAccess = (n: number) => (
  <Issue n={n} tip="Prompts live in jargon and 6 places" block>{stage(760, <SettingsPage page="access" />)}</Issue>
);

const mock: Mock = {
  title: "Security prompts - lockout, trust, hook, grant, sudo",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="access" />, fixtures, width: 1200, height: 760,
    script: [{ say: "Access today: grants, YOLO, trust, path gate", target: '[data-testid="settings-content"]', act: "spot" }],
    phone: { page: <SettingsPage page="access" />, fixtures, script: [{ say: "Access today", target: '[data-testid="settings-content"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Lockout - open on this computer", width: 1000, fixtures,
      why: "F1: a lost cookie ended in 'Failed to load settings'. Now: one command, auto-unlock, a reason. Proof still required.",
      steps: [
        { label: "never authorized", proposed: stage(560, <Lockout r="a" />) },
        { label: "authorization expired", proposed: stage(620, <Lockout phase="expired" r="b" />) },
        { label: "why, opened", proposed: stage(660, <Lockout why r="c" />) },
        { label: "unlocked", proposed: stage(560, <Lockout phase="unlocked" r="d" />) },
      ],
    },
    {
      title: "Add folder - trust stays off", width: 1200, fixtures,
      why: "F5: 'Also trust this folder in pi' was pre-checked and re-checked itself. Now 'Trust this folder', off on every open.",
      current: currentAccess(1),
      proposed: stage(H, <AddFolderPage />),
    },
    {
      title: "Add folder - trust turned on", width: 1200, fixtures,
      why: "Turning trust on is allowed, but the wider reach is stated next to the switch. Every new open starts off again.",
      proposed: stage(H, <AddFolderPage trust r="t" />),
      script: [
        { say: "Trust starts off", target: "trust-row", act: "spot" },
        { say: "Turn it on: a warning appears", target: '[data-testid="trust-row"] [role="switch"]', act: "click" },
        { say: "Add the folder", target: "add-folder-confirm", act: "click" },
      ],
    },
    {
      title: "Setup script - only when one exists", width: 1200, fixtures,
      why: "F5: the hook prompt fired on /tmp and read 'gate: false / command: true'. Now only with a script, in plain words.",
      steps: [
        { label: "folder without a script", proposed: stage(H, <HookPage hook={false} open0={false} r="h" />) },
        { label: "script found", proposed: stage(H, <HookPage r="i" />) },
        { label: "Show script", proposed: stage(H, <HookPage showScript r="j" />) },
        { label: "after Always", proposed: stage(H, <HookPage open0={false} state0="always" r="k" />) },
      ],
    },
    {
      title: "File access - one prompt per project", width: 1200, fixtures,
      why: "Per-path prompts -> one for the project root, remembered. 'Stop asking' shows a timer and ends. Nonce check kept.",
      steps: [
        { label: "default: this project", proposed: stage(H, <Page overlay={<GrantDialog r="g" />} />) },
        { label: "narrower folder: one path left", proposed: stage(H, <Page overlay={<GrantDialog rung0="shared" r="n" />} />) },
        { label: "the left path asks again", proposed: stage(H, <Page overlay={<GrantDialog paths={["docs/architecture.md"]} r="m" />} />) },
        { label: "Stop asking chosen", proposed: stage(H, <Page overlay={<GrantDialog choice="stop" r="s" />} />) },
        { label: "Stop asking, 15 minutes, no pi trust", proposed: stage(H, <Page overlay={<GrantDialog choice="stop" mins0="15" yoloTrust={false} r="y" />} />) },
        { label: "while it runs", proposed: stage(260, <div className="bg-[var(--bg-primary)] p-4"><Fix n={1} tip="Countdown pill + Stop now" block><SessionBar /></Fix></div>) },
        { label: "Why? opened", proposed: stage(H, <Page overlay={<GrantDialog why r="w" />} />) },
      ],
    },
    {
      title: "Sudo - remember for a window", width: 1200, fixtures,
      why: "Sudo remembers for a bounded window: 5 min by default, never past the operator setting, with its end time. The command shows in full.",
      steps: [
        { label: "5 minutes (default)", proposed: stage(H, <Page overlay={<SudoDialog r="u" />} />) },
        { label: "wrong password", proposed: stage(H, <Page overlay={<SudoDialog wrong r="v" />} />) },
        { label: "don't remember", proposed: stage(H, <Page overlay={<SudoDialog remember="0" r="x" />} />) },
      ],
    },
    {
      title: "Security prompts - phone", phone: true, fixtures,
      why: "The grant prompt fits 375 px: radio cards stack, buttons stay reachable.",
      current: <Issue n={1} tip="Long page, no prompt context" block><div style={{ height: 760 }}><SettingsPage page="access" /></div></Issue>,
      proposed: <div style={{ height: 760 }} className="relative"><NextPhone page="folder-access" setup={null} pages={{ "folder-access": <><Behind /><GrantDialog fixed r="p" /></> }} /></div>,
    },
  ],
};
export default mock;
