// Pi runtime picker: one plain choice (Built-in / My own pi), one "my pi" field, global Save.
// Mock code only. Real kit parts (Section, OptionCard, BTN); the "current" side is a drawn stand-in.

import { BTN, BTN_PRIMARY, CONTROL, ItemRow, Section } from "@app/components/settings/kit/index.ts";
import { Fix, Issue, type Mock } from "mock-site/kit";
import type { ReactNode } from "react";

const mono = "font-mono text-[11px] text-[var(--text-tertiary)]";

// ---- current (drawn): 4 rows x 2 columns, Apply button, Custom per lane ----
function Current() {
  const row = (name: string, meta: string, on = false) => (
    <div className="flex items-center gap-2 rounded-lg border border-[var(--border-secondary)] p-2">
      <div className="flex-1 min-w-0"><div className="text-sm text-[var(--text-primary)]">{name}</div><div className={`${mono} truncate`}>{meta}</div></div>
      <span className={BTN}>{on ? "● New sessions" : "○ New sessions"}</span>
      <span className={BTN}>{on ? "● Import" : "○ Import"}</span>
    </div>
  );
  return (
    <Section title="Pi runtime">
      <div className="flex flex-col gap-2">
        <Issue n={1} tip="Two lanes, two columns, Apply button, per-lane custom paths" block>
          <div className="text-xs text-[var(--text-secondary)]">New sessions: pi 1.8.0 pinned | Server imports: pi 1.8.0 pinned</div>
        </Issue>
        {row("Automatic", "1.8.0 · …/node_modules/@earendil-w…")}
        {row("Bundled (bare import)", "1.8.0 · …/node_modules/@earendil-w…", true)}
        {row("npm global", "1.10.0 · ~/.nvm/…/pi-coding-agent")}
        {row("On PATH", "version unknown")}
        <div className="flex gap-2">
          <span className={`${BTN} opacity-50`}>Apply</span>
          <span className={BTN}>Rescan</span>
        </div>
        <div className="text-xs text-[var(--text-tertiary)]">Advanced: Custom start entry (pi) / Custom import entry (pi-coding-agent)</div>
      </div>
    </Section>
  );
}

// ---- proposed: real kit ItemRow per install, radio on the left, ⋮ for Remove, one-line Add ----
type Add = "closed" | "ok" | "bad" | "old";
type Inst = { id: string; title: string; meta: string; tag?: string; menu?: boolean; off?: boolean };
const LIST: Inst[] = [
  { id: "b", title: "pi 1.8.0", meta: "Built-in", tag: "Default" },
  { id: "g", title: "pi 1.10.0", meta: "npm global · ~/.nvm/versions/node/v26.9.0/bin/pi" },
  { id: "w", title: "pi", meta: "On PATH · /usr/local/bin/pi" },
  { id: "d", title: "pi 1.9.2", meta: "~/dev/pi-fork/dist/cli.js", menu: true },
  { id: "o", title: "pi 1.6.2", meta: "Too old (needs 1.8+) · /opt/legacy/pi", menu: true, off: true },
];

function Radio({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full border ${on ? "border-[var(--accent-primary)]" : "border-[var(--border-strong)]"}`}>
      {on && <span className="size-2 rounded-full bg-[var(--accent-primary)]" />}
    </span>
  );
}

function Pill({ children }: { children: ReactNode }) {
  return <span className="rounded-full border border-[var(--border-secondary)] px-1.5 text-[11px] text-[var(--text-secondary)]">{children}</span>;
}

function Proposed({ pick = "b", add = "closed", ring = false }: { pick?: string; add?: Add; ring?: boolean }) {
  const field = add === "ok" ? "~/work/pi-next/dist/cli.js" : add === "bad" ? "~/Downloads" : add === "old" ? "/opt/legacy/pi" : "";
  const note = add === "ok" ? "pi 1.10.1" : add === "bad" ? "No pi found there" : add === "old" ? "pi 1.6.2 is too old" : "";
  const list = (
    <div className="flex flex-col gap-1">
      {LIST.map((i) => (
        <div key={i.id} className={`flex items-center gap-3 rounded-md px-2 ${pick === i.id ? "bg-[var(--bg-tertiary)]" : ""} ${i.off ? "opacity-60" : ""}`}>
          <Radio on={pick === i.id} />
          <div className="min-w-0 flex-1">
            <ItemRow title={i.title} meta={i.meta} status={i.tag ? <Pill>{i.tag}</Pill> : undefined} menu={i.menu ? [{ label: "Remove", onSelect: () => {} }] as never : undefined} />
          </div>
        </div>
      ))}
    </div>
  );
  const adder = add === "closed" ? (
    <div className="mt-2"><span className={BTN}>Add a pi…</span></div>
  ) : (
    <div className="mt-2 flex flex-col gap-1">
      <div className="flex gap-2">
        <input readOnly value={field} aria-invalid={add === "bad"} className={`${CONTROL} min-w-0 flex-1`} />
        <span className={BTN}>Browse</span>
        <span className={add === "bad" ? `${BTN} opacity-50` : BTN}>Add</span>
      </div>
      <div className={`text-[12px] ${add === "ok" ? "text-[var(--severity-success-fg)]" : "text-[var(--severity-warning-fg)]"}`}>{note}</div>
    </div>
  );
  return (
    <Section title="Pi runtime" testId="pi-runtime-card" help="The pi that runs your sessions.">
      {ring ? <Fix n={1} tip="One list. Add any pi; pick one." block>{list}</Fix> : list}
      {adder}
    </Section>
  );
}

function Shell({ children, dirty }: { children: ReactNode; dirty?: boolean }) {
  return (
    <div className="flex flex-col bg-[var(--bg-primary)]">
      <div className="p-4 flex flex-col gap-3">{children}</div>
      <div>
        <div className="flex items-center justify-end gap-2 border-t border-[var(--border-primary)] px-4 py-2 text-xs">
          <span className="mr-auto text-[var(--text-tertiary)]">{dirty ? "Unsaved · restart needed" : "No changes"}</span>
          <span className={`${BTN} ${dirty ? "" : "opacity-50"}`}>Discard</span>
          <span className={`${BTN_PRIMARY} ${dirty ? "" : "opacity-50"}`}>Save</span>
        </div>
      </div>
    </div>
  );
}

const mock: Mock = {
  title: "Pi runtime - list of pi installs",
  category: "Settings",
  locate: {
    page: <Shell><Proposed /></Shell>,
    script: [{ say: "Settings > System > pi: the runtime card", target: "pi-runtime-card", act: "spot" }],
    phone: { page: <Shell><Proposed /></Shell>, script: [{ say: "Same card on a phone", target: "pi-runtime-card", act: "spot" }] },
  },
  frames: [
    { title: "Default (Built-in selected)", width: 640, why: "One grouped list; Save is the page Save bar (no Apply button).",
      current: <Current />, proposed: <Shell><Proposed ring /></Shell> },
    { title: "Own pi selected", width: 640, why: "Pick any registered pi; Save is the page Save bar.",
      proposed: <Shell dirty><Proposed pick="d" /></Shell> },
    { title: "Adding a pi - states", width: 520, why: "Validate before it joins the list; say why a path is rejected.",
      steps: [
        { label: "valid", proposed: <Shell dirty><Proposed add="ok" ring /></Shell> },
        { label: "folder pasted", proposed: <Shell><Proposed add="bad" /></Shell> },
        { label: "too old", proposed: <Shell><Proposed add="old" /></Shell> },
      ] },
    { title: "Phone", phone: true, why: "Rows stack; paths truncate.", proposed: <Shell dirty><Proposed pick="g" /></Shell> },
  ],
};
export default mock;
