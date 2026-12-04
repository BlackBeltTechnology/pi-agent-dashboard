// System › pi: Pi runtime card, legacy-credentials warning, pi settings Form + the redesigned JSON editor (ui-plan §5).
// Current = REAL SettingsPanel "pi-settings" (the JSON tab is opened by a current-side script click on the real Monaco editor).
// Proposed = NextSettings + field kit. EDITOR STAND-IN: Monaco is lazy-loaded and its workers cannot mount inside a mock pane, so the
// Proposed JSON editor is a faithful stand-in (a real <textarea> with a line-number gutter, real JSON.parse validation, line:col errors,
// jump-to-error, Format, Validate). Same layout and behaviour as the planned Monaco wrapper (PiSettingsJsonEditor.tsx: height 320 -> fill,
// min 480; markers + list come from the same parse errors). Syntax colouring is the only thing Monaco adds.
// Audit: F14 (editor fixed 320 px, no focus/validation/save feedback), F7 (Default model row), F12.
//
// Feature map (every control on today's pi settings page + Pi runtime box -> where it is now):
//   General › Pi runtime box (New sessions lane, Server imports lane, Keep both in sync, Automatic, custom entry paths)
//                                                      -> Pi runtime card: version + "Change…" panel (two lanes, Keep in sync, Advanced custom paths)
//   Legacy credentials warning (what it is, move to Providers / delete in JSON, JSON note) -> one-line compact SettingsNotice with "Review and clean up" (runs from Form tab)
//   Form | JSON mode switch (+ unsaved-switch prompt)    -> Form / JSON tabs; unsaved edits are carried by the Save bar, no switch prompt
//   Filter by name, key or description                   -> Filter box (kept)
//   "Set or changed only" checkbox                       -> kept
//   Category chips (9) with counts                       -> kept as chips (jump links)
//   Rows: label + config key (monospace) + control       -> Row: label + `?` (hint, key, default) + control; "Changed" pill only when edited; Default model row links to Models
//   "Sync defaults", managed-keys list, conflict/reload  -> Advanced under the form (Sync defaults, Keys managed elsewhere); reload note in the Save bar region
//   JSON: Monaco 320 px, no toolbar, errors only on save -> fills height (min 480), Format / Validate / Show defaults / Copy path (BTN toolbar), gutter markers, error list with jump, ~/ paths
import { Advanced, BTN, CONTROL, HelpTip, ItemRow, NextPhone, NextSettings, PageHeader, Row, type SaveState, Section, Select, Switch, TextInput } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsFacts, SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useMemo, useRef, useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 900;
const noop = () => {};

// -- Pi runtime ---------------------------------------------------------------------------------
function RuntimeCard() {
  const [open, setOpen] = useState(false);
  const [sync, setSync] = useState(true);
  const [lane, setLane] = useState("bundled");
  const opts = [{ value: "bundled", label: "Bundled 1.6.0 (tested)" }, { value: "npm", label: "npm global 1.6.1 (not tested here)" }, { value: "auto", label: "Automatic" }];
  return (
    <Section title="Pi runtime" help="The pi program that runs your sessions." testId="pi-runtime-card">
      <ItemRow title="pi 1.6.0" meta="Used for new sessions and for reading old ones." testId="pi-runtime"
        status={<SettingsStatusPill tone="success">Bundled, tested</SettingsStatusPill>}
        action={<button type="button" className={BTN} aria-expanded={open} onClick={() => setOpen(!open)} data-testid="next-runtime-change">Change…</button>} />
      {open && (
        <>
          <Row label="New sessions" testId="pi-lane-sessions" help="Runs each session you start."><Select label="New sessions" value={lane} onChange={setLane} options={opts} /></Row>
          <Row label="Server imports" testId="pi-lane-imports" disabled={sync} help="Reads old session files. Changing it needs a server restart."><Select label="Server imports" value={lane} onChange={noop} options={opts} /></Row>
          <Row label="Keep both the same" testId="pi-lane-sync" help="Mixing two pi versions can make old sessions look different."><Switch label="Keep both the same" checked={sync} onChange={setSync} /></Row>
          <Advanced count={2}>
            <Row stacked label="Custom start file" help="Path to a pi you built yourself." keyName="toolOverrides.pi"><TextInput label="Custom start file" mono value="" onChange={noop} placeholder="~/code/pi/dist/cli.js" /></Row>
            <Row stacked label="Custom import file" help="Path to a pi-coding-agent build." keyName="toolOverrides.pi-coding-agent"><TextInput label="Custom import file" mono value="" onChange={noop} placeholder="~/code/pi/dist/index.js" /></Row>
          </Advanced>
        </>
      )}
    </Section>
  );
}

// -- Form ---------------------------------------------------------------------------------------
type RowKind = "tri" | "text" | "choice" | "link";
interface PiRow { cat: string; label: string; key: string; hint: string; kind: RowKind; set?: boolean; options?: string[]; def?: string }
const CATS = ["Model and thinking", "Interaction", "Tools", "Sessions and context", "Terminal and display", "Network", "Shell", "Resources", "Updates and privacy"];
const ROWS: PiRow[] = [
  { cat: "Model and thinking", label: "Default model", key: "defaultProvider / defaultModel / defaultThinkingLevel", hint: "Startup model and thinking level. Managed in Models.", kind: "link" },
  { cat: "Model and thinking", label: "Hide thinking blocks", key: "hideThinkingBlock", hint: "Hide thinking blocks in pi's transcript.", kind: "tri", def: "off" },
  { cat: "Model and thinking", label: "Cache notices", key: "showCacheMissNotices", hint: "Notices for cache misses, cache warming, compaction usage and provider recovery.", kind: "tri", def: "off" },
  { cat: "Model and thinking", label: "Cache warming", key: "cacheWarming", hint: "Keep provider prompt caches warm during runs; idle warms for up to 30 minutes between runs.", kind: "choice", options: ["off", "streaming", "idle"], set: true, def: "idle" },
  { cat: "Model and thinking", label: "Thinking budget: high", key: "thinkingBudgets.high", hint: "Token budget for the high thinking level.", kind: "text", set: true },
  { cat: "Model and thinking", label: "Thinking budget: low", key: "thinkingBudgets.low", hint: "Token budget for the low thinking level.", kind: "text" },
  { cat: "Interaction", label: "Quiet startup", key: "quietStartup", hint: "Skip the startup banner in the terminal.", kind: "tri", def: "off" },
];

function FormTab({ onChange }: { onChange: (key: string) => void }) {
  const [q, setQ] = useState("");
  const [only, setOnly] = useState(false);
  const [vals, setVals] = useState<Record<string, string>>({});
  const rows = ROWS.filter((r) => (!only || r.set || vals[r.key] !== undefined) && `${r.label} ${r.key} ${r.hint}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input aria-label="Filter settings" placeholder="Filter by name, key or description" value={q} onChange={(e) => setQ(e.target.value)} data-testid="next-pi-filter"
          className={`${CONTROL} min-h-[36px] min-w-[220px] flex-1 placeholder:text-[var(--text-secondary)]`} />
        <label className="flex items-center gap-2 text-[13px] text-[var(--text-primary)]"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />Set or changed only</label>
      </div>
      <div className="mb-4 flex flex-wrap gap-1.5" role="list" aria-label="Categories">
        {CATS.map((c) => <button key={c} type="button" role="listitem" className="focus-ring min-h-[28px] rounded-full border border-[var(--border-secondary)] px-3 text-[12px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]">{c}</button>)}
      </div>
      <Section title="Model and thinking">
        {rows.filter((r) => r.cat === "Model and thinking").map((r) => <PiFormRow key={r.key} r={r} v={vals[r.key]} set={(v) => { setVals({ ...vals, [r.key]: v }); onChange(r.key); }} />)}
      </Section>
      {rows.some((r) => r.cat === "Interaction") && <Section title="Interaction">{rows.filter((r) => r.cat === "Interaction").map((r) => <PiFormRow key={r.key} r={r} v={vals[r.key]} set={(v) => { setVals({ ...vals, [r.key]: v }); onChange(r.key); }} />)}</Section>}
      {rows.length === 0 && <SettingsNotice tone="info">No setting matches "{q}". Clear the filter to see all 71.</SettingsNotice>}
      <Advanced count={3}>
        <Row label="Sync defaults" testId="pi-sync-defaults" help="Copy the dashboard's recommended values into pi's file."><button type="button" className={BTN}>Sync defaults</button></Row>
        <Row label="Packages" testId="pi-packages-link" keyName="packages" help="The packages pi loads are managed in Add-ons, not here."><button type="button" className="focus-ring text-[13px] font-semibold text-[var(--accent-primary)] hover:underline">Open Add-ons</button></Row>
        <SettingsFacts rows={[["Managed elsewhere", <code key="k" className="font-mono">dashboardPluginBridges, _dashboardManagedPackages, lastChangelogVersion, extensionChangelogVersions</code>]]} />
      </Advanced>
    </>
  );
}
function PiFormRow({ r, v, set }: { r: PiRow; v?: string; set: (v: string) => void }) {
  const changed = v !== undefined;
  const common = { label: r.label, help: r.hint, keyName: r.key, def: r.def ?? "built-in", testId: `pi-${r.key.replace(/[^a-z0-9]+/gi, "-")}`,
    status: changed ? <SettingsStatusPill tone="info">Changed</SettingsStatusPill> : undefined };
  if (r.kind === "link") return (
    <Row {...common} def={undefined}>
      <code className="font-mono text-[12px] text-[var(--text-secondary)]">claude-sonnet-5-5</code>
      <button type="button" className="focus-ring text-[13px] font-semibold text-[var(--accent-primary)] hover:underline">Open in Models</button>
    </Row>
  );
  if (r.kind === "text") return <Row {...common}><TextInput label={r.label} mono width="w-40" value={v ?? (r.set ? "16384" : "")} onChange={set} placeholder="built-in" /></Row>;
  const options = r.kind === "tri" ? ["default", "on", "off"] : ["default", ...(r.options ?? [])];
  return <Row {...common}><Select label={r.label} value={v ?? (r.set ? r.def ?? "default" : "default")} onChange={set} width="w-44"
    options={options.map((o) => ({ value: o, label: o === "default" ? `Default (${r.def ?? "built-in"})` : o }))} /></Row>;
}

// -- JSON editor stand-in -----------------------------------------------------------------------
const VALID = `{
  "packages": [
    "~/code/pi-agent-dashboard/packages/extension",
    "~/code/pi-agent-dashboard/packages/roles-plugin/src/bridge/index.ts"
  ],
  "defaultProvider": "anthropic",
  "defaultModel": "claude-sonnet-5-5",
  "defaultThinkingLevel": "medium",
  "hideThinkingBlock": false,
  "cacheWarming": "idle",
  "thinkingBudgets": {
    "high": 16384
  }
}
`;
const DIRTY = VALID.replace('"hideThinkingBlock": false', '"hideThinkingBlock": true');
const BROKEN = VALID.replace('"defaultThinkingLevel": "medium",', '"defaultThinkingLevel": "medium"');
const DEFAULTS = ['"quietStartup": false', '"showCacheMissNotices": false', '"thinkingBudgets.low": "built-in"', '"thinkingBudgets.medium": "built-in"'];
const LH = 20;

interface JsonErr { line: number; col: number; msg: string; pos: number }
function parseErr(text: string): JsonErr | null {
  try { JSON.parse(text); return null; } catch (e) {
    const m = String((e as Error).message);
    let pos = Number(/position (\d+)/.exec(m)?.[1] ?? 0);
    // a missing comma is reported at the NEXT token; point at the end of the previous one (what editors show)
    if (/Expected ','/.test(m)) while (pos > 0 && /\s/.test(text[pos - 1])) pos--;
    const before = text.slice(0, pos).split("\n");
    return { line: before.length, col: before[before.length - 1].length + 1, msg: m.replace(/ in JSON at position.*$/, "").replace(/\s*\(line.*\)$/, ""), pos };
  }
}

function JsonEditor({ text, onText, savedText }: { text: string; onText: (t: string) => void; savedText: string }) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const [defaults, setDefaults] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const err = useMemo(() => parseErr(text), [text]);
  const lines = text.split("\n").length;
  const jump = (e: JsonErr) => { const el = ta.current; if (!el) return; el.focus(); el.setSelectionRange(e.pos, e.pos + 1); };
  const btn = BTN;
  return (
    <div data-testid="next-json-editor">
      <div className="mb-2 flex flex-wrap items-center gap-2" role="toolbar" aria-label="JSON editor">
        <button type="button" className={btn} disabled={!!err} data-testid="next-json-format" onClick={() => { try { onText(`${JSON.stringify(JSON.parse(text), null, 2)}\n`); setNote("Formatted"); } catch { /* blocked while invalid */ } }}>Format</button>
        <button type="button" className={btn} data-testid="next-json-validate" onClick={() => setNote(err ? `1 error: line ${err.line}, column ${err.col}` : "Valid JSON")}>Validate</button>
        <label className="ml-1 flex items-center gap-1.5 text-[12px] text-[var(--text-primary)]"><input type="checkbox" checked={defaults} onChange={(e) => setDefaults(e.target.checked)} />Show defaults</label>
        <span className="flex-1" />
        <span role="status" className="text-[12px] text-[var(--text-secondary)]">{note}</span>
        <button type="button" className={btn} onClick={() => setNote("Copied ~/.pi/agent/settings.json")}>Copy path</button>
      </div>
      {/* click anywhere in the frame focuses the editor (fixes keys leaking to the page, F3) */}
      <div onClick={() => ta.current?.focus()} data-testid="next-json-frame"
        className={`flex overflow-auto rounded-md border bg-[var(--bg-primary)] ${err ? "border-[var(--severity-error-border)]" : "border-[var(--border-secondary)]"}`} style={{ minHeight: 480, maxHeight: 560 }}>
        <div aria-hidden className="shrink-0 select-none py-2 text-right font-mono text-[12px] text-[var(--text-secondary)]" style={{ width: 52, lineHeight: `${LH}px` }}>
          {Array.from({ length: lines }, (_, i) => (
            <div key={i} className={`flex items-center justify-end gap-1 pr-2 ${err && err.line === i + 1 ? "bg-[var(--severity-error-bg)] text-[var(--severity-error-fg)]" : ""}`} style={{ height: LH }}>
              {err && err.line === i + 1 ? <span className="h-2 w-2 rounded-full bg-[var(--severity-error-fg)]" title={err.msg} /> : null}{i + 1}
            </div>
          ))}
        </div>
        <textarea ref={ta} aria-label="pi settings.json" spellCheck={false} wrap="off" value={text} onChange={(e) => onText(e.target.value)} aria-invalid={!!err} aria-describedby="json-errors"
          className="flex-1 resize-none bg-transparent py-2 pr-3 font-mono text-[12px] text-[var(--text-primary)] outline-none" style={{ lineHeight: `${LH}px`, height: lines * LH + 24, minWidth: 0, overflow: "hidden" }} />
      </div>
      <div id="json-errors" data-testid="next-json-errors" className="mt-2" aria-live="polite">
        {err ? (
          <ul className="flex flex-col gap-1">
            <li><button type="button" onClick={() => jump(err)} className="focus-ring flex w-full items-center gap-2 rounded-md border border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] px-3 min-h-[36px] text-left text-[12px] text-[var(--severity-error-fg)]">
              <code className="font-mono font-semibold">{err.line}:{err.col}</code><span className="flex-1">{err.msg}</span><span className="underline">Go to line</span></button></li>
          </ul>
        ) : <p className="text-[12px] text-[var(--text-secondary)]">{text === savedText ? "Valid JSON. Home folders show as ~/ and are saved as full paths." : "Valid JSON. Save to apply."}</p>}
      </div>
      {defaults && (
        <div className="mt-2 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-2" data-testid="next-json-defaults">
          <div className="mb-1 text-[12px] font-semibold text-[var(--text-primary)]">pi's built-in values (read-only, not saved)</div>
          <pre className="font-mono text-[12px] text-[var(--text-secondary)]">{DEFAULTS.join("\n")}</pre>
        </div>
      )}
    </div>
  );
}

// -- Whole page ---------------------------------------------------------------------------------
function PiBody({ tab, text, onText, savedText, onForm, legacy = true }: { tab: "form" | "json"; text: string; onText: (t: string) => void; savedText: string; onForm: (k: string) => void; legacy?: boolean }) {
  const [t, setT] = useState(tab);
  const tabBtn = (id: "form" | "json", label: string) => (
    <button type="button" role="tab" aria-selected={t === id} data-testid={`next-pi-tab-${id}`} onClick={() => setT(id)}
      className={`focus-ring min-h-[36px] px-4 text-[13px] font-semibold ${t === id ? "bg-[var(--bg-tertiary)] text-[var(--text-primary)]" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>{label}</button>
  );
  return (
    <>
      <PageHeader title="pi" description={<>The pi program and its own settings file (~/.pi/agent/settings.json).<HelpTip label="pi settings file">Saving reloads running sessions. This edits the global file; a project <code className="font-mono">.pi/settings.json</code> may override it.</HelpTip></>} />
      <RuntimeCard />
      {legacy && (
        <div className="mb-4"><SettingsNotice tone="warning" actions={<button type="button" className={BTN}>Review and clean up</button>}>
          2 provider keys still sit in pi's file. Move them to Providers.
        </SettingsNotice></div>
      )}
      <div role="tablist" aria-label="Edit as" className="mb-3 inline-flex overflow-hidden rounded-md border border-[var(--border-secondary)]">{tabBtn("form", "Form")}{tabBtn("json", "JSON")}</div>
      {t === "form" ? <FormTab onChange={onForm} /> : <JsonEditor text={text} onText={onText} savedText={savedText} />}
    </>
  );
}

function PiPage({ tab = "form", initial = VALID, scenario, h = H }: { tab?: "form" | "json"; initial?: string; scenario?: "valid" | "dirty" | "invalid"; h?: number }) {
  const [text, setText] = useState(initial);
  const [formKeys, setFormKeys] = useState<string[]>([]);
  const err = parseErr(text);
  const count = (text !== VALID ? 1 : 0) + formKeys.length;
  const bar: SaveState = count === 0 ? { kind: "clean" } : { kind: "dirty", count, invalid: err ? `Fix 1 JSON error to save (line ${err.line})` : undefined };
  return (
    <div style={{ height: h }} data-scenario={scenario}>
      <NextSettings page="pi" setup={null} saveBar={bar} dirty={count ? ["pi"] : []}
        children={<PiBody tab={tab} text={text} onText={setText} savedText={VALID} onForm={(k) => setFormKeys((p) => (p.includes(k) ? p : [...p, k]))} />} />
    </div>
  );
}

const mock: Mock = {
  title: "pi - runtime, settings form, JSON editor",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="pi-settings" />, fixtures, width: 1200, height: H,
    script: [{ say: "pi settings", target: '[data-testid="settings-content"]', act: "spot" }],
    phone: { page: <SettingsPage page="pi-settings" />, fixtures, script: [{ say: "pi settings", target: '[data-testid="settings-content"]', act: "spot" }] },
  },
  frames: [
    {
      title: "pi - Form", width: 1200, fixtures,
      why: "Runtime box was in General, Default model dead-ended, keys raw -> one System page with a runtime card (F7, F14).",
      current: <Issue n={1} tip="Runtime lives elsewhere, raw keys" block><div style={{ height: H }}><SettingsPage page="pi-settings" /></div></Issue>,
      proposed: <Fix n={1} tip="Runtime card + warning + form" block><PiPage /></Fix>,
    },
    {
      title: "pi - JSON editor today vs proposed", width: 1200, fixtures, side: "current",
      why: "Today the editor is 320 px, unfocusable, silent on errors. Proposed fills height, validates live (F14).",
      current: <Issue n={2} tip="320 px, no toolbar, no errors" block><div style={{ height: H }}><SettingsPage page="pi-settings" /></div></Issue>,
      proposed: <Fix n={2} tip="Fills height, toolbar, errors" block><PiPage tab="json" h={1120} /></Fix>,
      script: [
        { say: "Open the JSON tab", target: "pi-settings-mode-json", act: "click" },
        { say: "the 320 px editor", target: "pi-settings-page", act: "spot" },
      ],
    },
    {
      title: "pi - JSON states", width: 1200, fixtures,
      why: "Valid is clean; an edit shows the Save bar; invalid JSON blocks Save and lists line:col with a jump (F14).",
      steps: [
        { label: "valid", proposed: <PiPage tab="json" scenario="valid" h={1120} /> },
        { label: "dirty", proposed: <Fix n={3} tip="Edit joins the Save bar" block><PiPage tab="json" initial={DIRTY} scenario="dirty" h={1120} /></Fix> },
        { label: "invalid", proposed: <Fix n={4} tip="Marker + list, Save blocked" block><PiPage tab="json" initial={BROKEN} scenario="invalid" h={1120} /></Fix> },
      ],
    },
    {
      title: "pi - phone", phone: true, fixtures,
      why: "Editor keeps 480 px and scrolls inside; toolbar wraps; error list sits under it.",
      current: <Issue n={5} tip="Form rows crowd the width" block><div style={{ height: 760 }}><SettingsPage page="pi-settings" /></div></Issue>,
      proposed: <Fix n={5} tip="Runtime card, tabs, wrapped toolbar" block><div style={{ height: 760 }}><NextPhone page="pi" pages={{ pi: <PiBody tab="form" text={VALID} onText={noop} savedText={VALID} onForm={noop} /> }} /></div></Fix>,
    },
  ],
};
export default mock;
export type { ReactNode };
