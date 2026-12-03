// Extend > Add-ons: ONE catalog replacing Add-ons hub + Plugins (21 toggles) + Extensions + Packages.
// Current = the REAL SettingsPanel at /settings/add-ons (and /settings/plugins for the 2nd surface). Proposed = shared next shell.
// Audit: F4 (Add-ons / Plugins / Extensions / Packages / Skills synonyms, fixtures visible), F11 (jargon), F12 ("6" badge unexplained).
// Feature map (every old control -> where it is now):
//  Add-ons hub header "Check Now" + "Last checked"        -> page header action "Check for updates" + "Last checked 11m ago"
//  "What are extensions and plugins?" glossary (4 cards)   -> one-line "What's the difference?" disclosure (same text, 4 cards when open)
//  Labels legend (dashboard UI / extension / bridge / ...) -> kind chips (Dashboard plugin, pi extension, Skill, Package); kind shown per row only when ungrouped
//  Tabs Installed (31) / Updates (1) / Discover / Issues (6)-> tabs Installed / Browse / Problems; Updates = "Update available" status pill + status filter + "Update" button per row
//  Local-source banner ("1 add-ons run from local source")  -> "Local source" origin pill on the row + Origin filter
//  "Delivered by" facts (pi-dashboard 31 / community / pi core) -> Origin filter select with counts
//  Filter box, Local source / From pi-dashboard / Community / Has dashboard UI / Agent only / Disabled chips -> Search box + kind chips + one "Filter" popover (From, Status, Group by)
//  Group by (kind)                                          -> "Group by" Select inside the Filter popover (Kind / None)
//  Core / Agent + dashboard / Dashboard-only sections       -> Group by Kind headings (Core, pi extension, Dashboard plugin, ...)
//  Plugins page: 21 enable checkboxes + On pill + cog       -> ItemRow switch (no On pill) + "Settings" in the row menu (cog)
//  Plugins: "requires pi extension X [Install]", "depends on" -> row notice "Needs pi extension X" + Install; "Needs MCP client" dependency note
//  Plugins: Fixture Trusted Policy (test), Demo Plugin (fixture) -> hidden unless System > Developer > Show test fixtures
//  Extensions page (bridge toggle), Packages (folder scope)  -> rows of kind pi extension / Package; folder scope = same list with Inherited/Added chips (folder mock)
//  Electron runtime updates banner                          -> Updates row "pi (core agent) 1.6.0 -> 1.7.0 Update" (pill + button)
//  Row menu (remove, details, README)                      -> row ⋮ menu: Settings, Update, Show files, Uninstall (confirm)
import { BTN, HelpTip, ItemRow, NextPhone, NextSettings, PageHeader, Section, Select, Switch } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import { mdiChevronDown, mdiChevronRight, mdiFilterVariant, mdiMagnify, mdiRefresh } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 1000;

type Kind = "Dashboard plugin" | "pi extension" | "Skill" | "Package";
interface AddOn { id: string; name: string; kind: Kind; origin: "pi-dashboard" | "Community" | "Local source"; version: string; blurb: string; on: boolean; page?: string; needs?: string; dep?: string; update?: string; fixture?: boolean }

const ROWS: AddOn[] = [
  { id: "pi", name: "pi (core agent)", kind: "Package", origin: "Community", version: "1.6.0", blurb: "The coding agent every session runs. Always on.", on: true, update: "1.7.0" },
  { id: "bridge", name: "pi-dashboard bridge", kind: "pi extension", origin: "Local source", version: "0.11.0", blurb: "Lets pi sessions talk to this dashboard. Always on.", on: true },
  { id: "teams", name: "Agent Teams", kind: "Dashboard plugin", origin: "pi-dashboard", version: "0.11.0", blurb: "Run several agents together and watch them on one board.", on: true },
  { id: "apple", name: "Apple Tools", kind: "Dashboard plugin", origin: "pi-dashboard", version: "0.11.0", blurb: "Calendar, Notes and Reminders for pi on macOS.", on: true, page: "Apple Tools", dep: "MCP servers" },
  { id: "auto", name: "Automations", kind: "Dashboard plugin", origin: "pi-dashboard", version: "0.11.0", blurb: "Run a prompt on a schedule or when something happens.", on: true, page: "Automations" },
  { id: "discord", name: "Discord bridge", kind: "Dashboard plugin", origin: "pi-dashboard", version: "0.11.0", blurb: "Chat with pi from Discord.", on: true, page: "Discord bridge" },
  { id: "ctx", name: "Context mode", kind: "Dashboard plugin", origin: "pi-dashboard", version: "0.11.0", blurb: "Keeps long sessions small by storing tool output outside the chat.", on: true, page: "Context mode", needs: "context-mode" },
  { id: "cost", name: "Cost", kind: "Dashboard plugin", origin: "pi-dashboard", version: "0.11.0", blurb: "Estimates what each session costs.", on: true, page: "Cost" },
  { id: "flows", name: "Flows", kind: "Dashboard plugin", origin: "pi-dashboard", version: "0.11.0", blurb: "Multi-step agent workflows you can edit as YAML.", on: true, page: "Flows" },
  { id: "goal", name: "Goal", kind: "Dashboard plugin", origin: "pi-dashboard", version: "0.11.0", blurb: "Keep an agent working toward a goal across sessions.", on: true, page: "Goal", needs: "@ricoyudog/pi-goal-hermes" },
  { id: "grammar", name: "Grammar & spelling", kind: "Dashboard plugin", origin: "pi-dashboard", version: "0.11.0", blurb: "Checks your message before you send it.", on: true, page: "Grammar & spelling" },
  { id: "hermes", name: "Hermes memory", kind: "Dashboard plugin", origin: "pi-dashboard", version: "0.11.0", blurb: "Lets pi remember facts between sessions.", on: false, page: "Hermes memory", needs: "pi-hermes-memory" },
  { id: "browser", name: "Browser relay", kind: "Dashboard plugin", origin: "pi-dashboard", version: "0.11.0", blurb: "Lets pi use your logged-in Chrome.", on: true, page: "Browser relay" },
  { id: "doctor", name: "doctor", kind: "Skill", origin: "pi-dashboard", version: "0.11.0", blurb: "Diagnose why pi-flows, a model or a pi install is not working.", on: true },
  { id: "browser-skill", name: "browser", kind: "Skill", origin: "pi-dashboard", version: "0.11.0", blurb: "Browser automation through the agent-browser CLI.", on: true },
  { id: "demo", name: "Demo Plugin", kind: "Dashboard plugin", origin: "Local source", version: "0.0.0", blurb: "Test fixture.", on: true, fixture: true },
  { id: "fixture", name: "Fixture Trusted Policy", kind: "Dashboard plugin", origin: "Local source", version: "0.0.0", blurb: "Test fixture.", on: true, fixture: true },
];

const PROBLEMS = [
  { id: "p1", name: "Context mode", why: "Needs the pi extension context-mode, which is not installed.", action: "Install" },
  { id: "p2", name: "Goal", why: "Needs the pi extension @ricoyudog/pi-goal-hermes, which is not installed.", action: "Install" },
  { id: "p3", name: "Hermes memory", why: "Needs the pi extension pi-hermes-memory, which is not installed.", action: "Install" },
  { id: "p4", name: "Self-improvement memory", why: "Needs the pi extension pi-self-improve, which is not installed.", action: "Install" },
  { id: "p5", name: "Apple Tools", why: "Works through MCP servers, and that add-on is turned off.", action: "Turn on MCP servers" },
  { id: "p6", name: "~/code/old-bridge", why: "This local add-on's folder no longer exists, so pi cannot load it.", action: "Remove" },
];

const TOTAL: Record<string, number> = { Core: 1, "pi extension": 4, "Dashboard plugin": 21, Skill: 5 };
const CHIP = "focus-ring inline-flex items-center gap-1 min-h-[32px] rounded-full border px-3 text-[12px] font-semibold";
const chipCls = (on: boolean) => `${CHIP} ${on ? "border-[var(--accent-primary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)]" : "border-[var(--border-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`;

function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; aria?: string; badge?: { tone: "warning" | "neutral"; text: string } }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div role="tablist" className="mb-3 flex gap-1 border-b border-[var(--border-primary)]">
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} aria-label={t.aria} data-testid={`addons-tab-${t.id}`} onClick={() => onChange(t.id)}
          className={`focus-ring -mb-px flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 border-b-2 px-3 text-[13px] ${value === t.id ? "border-[var(--accent-primary)] font-semibold text-[var(--text-primary)]" : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>
          {t.label}{t.badge && <SettingsStatusPill tone={t.badge.tone}>{t.badge.text}</SettingsStatusPill>}
        </button>
      ))}
    </div>
  );
}

function Glossary() {
  const [open, setOpen] = useState(false);
  const card = (t: string, sub: string, body: string) => (
    <div className="rounded-md border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-2.5">
      <div className="text-[13px] font-semibold text-[var(--text-primary)]">{t}</div>
      <div className="text-[11px] text-[var(--text-secondary)]">{sub}</div>
      <p className="mt-1 text-[12px] text-[var(--text-primary)]">{body}</p>
    </div>
  );
  return (
    <div className="mb-2" data-testid="addons-glossary">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="addons-glossary-toggle" className="focus-ring flex min-h-[32px] items-center gap-1 rounded text-[13px] font-semibold text-[var(--tint-blue-fg)]">
        <Icon path={open ? mdiChevronDown : mdiChevronRight} size={0.6} aria-hidden />What&apos;s the difference?
      </button>
      {open && (
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {card("pi extension", "Runs inside pi, in every session", "Changes what the AI agent can do: new tools and commands during a session.")}
          {card("Skill", "Read by pi when a task matches", "Written know-how for the AI: step-by-step instructions for a kind of task. No code runs.")}
          {card("Dashboard plugin", "Runs in this dashboard only", "Changes what you see and control here: new screens, settings pages, card sections.")}
          <p className="text-[12px] text-[var(--text-secondary)] sm:col-span-3"><b className="text-[var(--text-primary)]">Package</b>: what you install, from npm, git or a folder. One package can hold any mix of the above.</p>
        </div>
      )}
    </div>
  );
}

function AddonRow({ r, on, onToggle, grouped }: { r: AddOn; on: boolean; onToggle: (v: boolean) => void; grouped: boolean }) {
  const [confirm, setConfirm] = useState(false);
  const always = r.id === "pi" || r.id === "bridge";
  const status = r.needs ? <SettingsStatusPill tone="warning">Needs setup</SettingsStatusPill>
    : r.update ? <SettingsStatusPill tone="info">Update available</SettingsStatusPill>
    : r.fixture ? <SettingsStatusPill tone="warning" icon={null}>Test fixture</SettingsStatusPill>
    : r.origin === "Local source" ? <SettingsStatusPill tone="info" icon={null}>Local source</SettingsStatusPill> : undefined;
  const meta = r.needs ? <>Needs the pi extension <code className="font-mono text-[var(--text-primary)]">{r.needs}</code></> : grouped ? r.blurb : `${r.kind} · ${r.blurb}`;
  const menu = [
    ...(r.page ? [{ label: "Settings" }] : []),
    ...(r.update ? [{ label: `Update to ${r.update}` }] : []),
    { label: "Show files" },
    ...(always ? [] : [{ label: "Uninstall", danger: true, onSelect: () => setConfirm(true) }]),
  ];
  return (
    <div data-testid={`addon-row-${r.id}`}>
      <ItemRow title={r.name} meta={meta} status={status}
        help={<>v{r.version} · from {r.origin}.{r.dep ? ` Works through ${r.dep}.` : ""}{r.needs ? ` ${r.blurb}` : ""}</>}
        action={r.needs ? <button type="button" className={BTN}>Install</button> : undefined}
        toggle={always ? <span className="text-[12px] text-[var(--text-secondary)]">Always on</span> : <Switch checked={on && !r.needs} disabled={!!r.needs} onChange={onToggle} label={`${r.name} enabled`} />}
        menu={menu} />
      {confirm && (
        <div role="alertdialog" aria-label={`Uninstall ${r.name}`} className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-[var(--severity-error-fg)]">
          <span>Uninstall {r.name}? Its files are removed.</span>
          <button type="button" className={BTN} onClick={() => setConfirm(false)}>Uninstall</button>
          <button type="button" className={BTN} onClick={() => setConfirm(false)}>Cancel</button>
        </div>
      )}
    </div>
  );
}

export function AddOnsBody({ tab: initialTab = "installed", showFixtures = false }: { tab?: "installed" | "browse" | "problems"; showFixtures?: boolean }) {
  const [tab, setTab] = useState(initialTab);
  const [kind, setKind] = useState<Kind | "all">("all");
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("kind");
  const [filterOpen, setFilterOpen] = useState(false);
  const [state, setState] = useState<Record<string, boolean>>(() => Object.fromEntries(ROWS.map((r) => [r.id, r.on])));
  const kinds: { id: Kind; n: number }[] = [{ id: "Dashboard plugin", n: 21 }, { id: "pi extension", n: 4 }, { id: "Skill", n: 5 }, { id: "Package", n: 1 }];
  const rows = ROWS.filter((r) => (showFixtures || !r.fixture) && (kind === "all" || r.kind === kind) && r.name.toLowerCase().includes(q.toLowerCase()));
  const order: Kind[] = ["Package", "pi extension", "Dashboard plugin", "Skill"];
  const groups = group === "kind" ? order.map((k) => ({ k: k === "Package" ? "Core" : k, items: rows.filter((r) => r.kind === k) })).filter((g) => g.items.length) : [{ k: "", items: rows }];
  return (
    <>
      <PageHeader title="Add-ons" description="Plugins, extensions, skills and packages that add to pi or this dashboard."
        actions={<><span className="text-[11px] text-[var(--text-secondary)]">Checked 11 min ago</span><button type="button" className={BTN} data-testid="addons-check"><Icon path={mdiRefresh} size={0.55} aria-hidden />Check for updates</button></>} />
      <SettingsNotice tone="warning" testId="addons-problems-notice" actions={<button type="button" className={BTN} data-testid="addons-see-problems" onClick={() => setTab("problems")}>Show them</button>}>
        6 add-ons need attention.
      </SettingsNotice>
      <div className="mt-3"><Glossary /></div>
      <Tabs tabs={[{ id: "installed", label: "Installed" }, { id: "browse", label: "Browse" }, { id: "problems", label: "", aria: "Needs attention: 6", badge: { tone: "warning", text: "6" } }]} value={tab} onChange={setTab} />
      {tab === "installed" && (
        <div data-testid="addons-installed">
          <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Kind">
            <button type="button" aria-pressed={kind === "all"} className={chipCls(kind === "all")} onClick={() => setKind("all")}>All 31</button>
            {kinds.map((k) => <button key={k.id} type="button" aria-pressed={kind === k.id} data-testid={`addons-kind-${k.id.replace(/\s+/g, "-")}`} className={chipCls(kind === k.id)} onClick={() => setKind(k.id)}>{k.id} {k.n}</button>)}
          </div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <label className="relative min-w-[160px] flex-1"><Icon path={mdiMagnify} size={0.6} aria-hidden className="absolute left-2 top-2 text-[var(--text-secondary)]" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter add-ons" aria-label="Filter add-ons" className="focus-ring min-h-[32px] w-full rounded border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] pl-7 pr-2 text-[13px] text-[var(--text-primary)]" /></label>
            <span className="relative inline-flex">
              <button type="button" aria-expanded={filterOpen} aria-haspopup="dialog" data-testid="addons-filter" onClick={() => setFilterOpen(!filterOpen)} className={BTN}>
                <Icon path={mdiFilterVariant} size={0.6} aria-hidden />Filter
              </button>
              {filterOpen && (
                <div role="dialog" aria-label="Filter add-ons" className="absolute right-0 top-full z-40 mt-1 flex w-[260px] flex-col gap-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-tertiary)] p-3 shadow-lg">
                  {[["From", "From", ["Anyone", "pi-dashboard (31)", "Community (0)", "Local source (1)"]], ["Status", "Status", ["Any", "Update available (1)", "Needs setup (4)", "Off"]]].map(([l, a, o]) => (
                    <label key={l as string} className="flex items-center justify-between gap-2 text-[13px] font-semibold text-[var(--text-primary)]">{l as string}<Select label={a as string} value={(o as string[])[0]} options={o as string[]} width="w-36" /></label>
                  ))}
                  <label className="flex items-center justify-between gap-2 text-[13px] font-semibold text-[var(--text-primary)]">Group by
                    <Select label="Group by" value={group} onChange={setGroup} options={[{ value: "kind", label: "Kind" }, { value: "none", label: "None" }]} width="w-36" /></label>
                </div>
              )}
            </span>
          </div>
          {groups.map((g) => (
            <Section key={g.k} title={g.k ? `${g.k} ${TOTAL[g.k] ?? g.items.length}` : "All add-ons"}>
              {g.items.map((r) => <AddonRow key={r.id} r={r} on={state[r.id]} grouped={!!g.k} onToggle={(v) => setState({ ...state, [r.id]: v })} />)}
              {TOTAL[g.k] && !q && kind === "all" && TOTAL[g.k] > g.items.length && <button type="button" className="focus-ring min-h-[32px] text-left text-[13px] font-semibold text-[var(--tint-blue-fg)]">Show {TOTAL[g.k] - g.items.length} more</button>}
            </Section>
          ))}
          {rows.length === 0 && <div className="flex items-center gap-3 text-[13px] text-[var(--text-secondary)]">Nothing matches.<button type="button" className={BTN} onClick={() => { setQ(""); setKind("all"); }}>Clear filter</button></div>}
          <p data-testid="addons-fixtures-note" className="text-[12px] text-[var(--text-secondary)]">
            {showFixtures ? "Test fixtures are shown because System > Developer > Show test fixtures is on." : "2 test fixtures are hidden. Turn on System > Developer > Show test fixtures to list them."}
          </p>
        </div>
      )}
      {tab === "browse" && (
        <div data-testid="addons-browse">
          <div className="mb-3 flex items-center gap-1.5">
            <label className="relative block flex-1"><Icon path={mdiMagnify} size={0.6} aria-hidden className="absolute left-2 top-2.5 text-[var(--text-secondary)]" />
              <input placeholder="Search packages, e.g. pi-hermes-memory" aria-label="Search packages" className="focus-ring min-h-[36px] w-full rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] pl-7 pr-2 text-[13px] text-[var(--text-primary)]" /></label>
            <HelpTip label="Browse" align="right">Searches npm for pi packages. Installing shows what a package contains before anything runs.</HelpTip>
          </div>
          <Section title="Results">
            {[["pi-hermes-memory", "Long-term memory for pi sessions.", "Dashboard plugin + pi extension"], ["context-mode", "Keeps tool output out of the chat to save context.", "pi extension"], ["@ricoyudog/pi-goal-hermes", "Goal tracking for pi.", "pi extension + skill"]].map(([n, d, k]) => (
              <ItemRow key={n} title={n} meta={d} help={`Contains: ${k}.`} action={<button type="button" className={BTN}>Install</button>} menu={[{ label: "README" }]} />
            ))}
          </Section>
        </div>
      )}
      {tab === "problems" && (
        <div data-testid="addons-problems">
          <Section title="Needs attention" help="These add-ons are turned on but cannot work yet. Fix one at a time; nothing here breaks your sessions.">
            {PROBLEMS.map((p) => <ItemRow key={p.id} title={p.name} meta={p.why} action={<button type="button" className={BTN}>{p.action}</button>} />)}
          </Section>
        </div>
      )}
    </>
  );
}

const mock: Mock = {
  title: "Add-ons - one catalog (Installed, Browse, ⚠ needs attention)",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="add-ons" />, fixtures, width: 1200, height: 760,
    script: [{ say: "Add-ons (and Plugins) in the rail", target: '[data-testid="settings-content"]', act: "spot" }],
    phone: { page: <SettingsPage page="add-ons" />, fixtures, script: [{ say: "the Add-ons page", target: '[data-testid="settings-content"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Add-ons - Installed, desktop", width: 1200, fixtures,
      why: "4 surfaces (hub, Plugins, Extensions, Packages) for one idea -> one catalog; the '6' is explained (F4, F12).",
      current: (<Issue n={1} tip="Hub + Plugins + Extensions + Packages" block><div style={{ height: H }}><SettingsPage page="add-ons" /></div></Issue>),
      proposed: (<Fix n={1} tip="One list, kind chips, toggle per row" block><div style={{ height: H }}><NextSettings page="add-ons" setup={null}><AddOnsBody /></NextSettings></div></Fix>),
    },
    {
      title: "Add-ons - Plugins page today vs row toggles", width: 1200, fixtures,
      why: "21 checkboxes + On pills + cogs on a separate page; fixtures listed (F4).",
      current: (<Issue n={2} tip="Separate page, test fixtures listed" block><div style={{ height: H }}><SettingsPage page="plugins" /></div></Issue>),
      proposed: (<Fix n={2} tip="Same toggles live in the catalog" block><div style={{ height: H }}><NextSettings page="add-ons" setup={null}><AddOnsBody /></NextSettings></div></Fix>),
    },
    {
      title: "Add-ons - tabs and fixtures", width: 1200, fixtures,
      why: "The ⚠ tab explains each of the 6; Browse reuses search; fixtures appear only with Developer > Show test fixtures.",
      steps: [
        { label: "problems", proposed: <Fix n={3} tip="Each problem says what to do" block><div style={{ height: 760 }}><NextSettings page="add-ons" setup={null}><AddOnsBody tab="problems" /></NextSettings></div></Fix> },
        { label: "browse", proposed: <div style={{ height: 760 }}><NextSettings page="add-ons" setup={null}><AddOnsBody tab="browse" /></NextSettings></div> },
        { label: "fixtures shown", proposed: <Fix n={4} tip="Only when Developer toggle is on" block><div style={{ height: 1100 }}><NextSettings page="add-ons" setup={null}><AddOnsBody showFixtures /></NextSettings></div></Fix> },
      ],
    },
    {
      title: "Add-ons - turn one off, filter by kind", width: 1200, fixtures,
      why: "A reviewer judges the row toggle and the kind chips.",
      proposed: <div style={{ height: H }}><NextSettings page="add-ons" setup={null}><AddOnsBody /></NextSettings></div>,
      script: [
        { say: "Filter to Skills", target: "addons-kind-Skill", act: "click", expect: (d) => !!d.querySelector('[data-testid="addon-row-doctor"]') },
        { say: "Back to Dashboard plugins", target: "addons-kind-Dashboard-plugin", act: "click" },
        { say: "Turn Cost off", target: '[data-testid="addon-row-cost"] [role="switch"]', act: "click", expect: (d) => d.querySelector('[data-testid="addon-row-cost"] [role="switch"]')?.getAttribute("aria-checked") === "false" },
        { say: "See the 6 problems", target: "addons-see-problems", act: "click", expect: (d) => !!d.querySelector('[data-testid="addons-problems"]') },
      ],
    },
    {
      title: "Add-ons - phone", phone: true, fixtures,
      why: "A 46-tab strip and wide rows -> drill-down list; rows stack, toggle stays reachable (F10).",
      current: (<Issue n={5} tip="Tab strip, wide badge rows" block><div style={{ height: 760 }}><SettingsPage page="add-ons" /></div></Issue>),
      proposed: (<Fix n={5} tip="Stacked rows, 44px targets" block><div style={{ height: 760 }}><NextPhone page="add-ons" pages={{ "add-ons": <AddOnsBody /> }} /></div></Fix>),
    },
  ],
};
export default mock;
