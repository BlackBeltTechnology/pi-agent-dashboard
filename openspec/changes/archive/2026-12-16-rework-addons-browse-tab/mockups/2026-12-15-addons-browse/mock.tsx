// Settings ▸ Add-ons ▸ Browse: rework of the tab where users find and install packages.
// Current = the REAL `AddonsDiscoverTab` (RecommendedExtensions wall, URL box, npm search, PackageCard grid)
// over real data captured from an isolated Docker dashboard (`packages.fixture.json`: /api/packages/recommended,
// /api/packages/search with and without `q=web`) plus the shared settings HAR.
// Proposed = three layout variants (A search-first, B store rail, C catalog table) built from the REAL settings
// kit (`Section`, `ItemRow`, `PageHeader`, `BTN`, `CONTROL`) and the real `PackageInstallConfirmDialog`.
// Both panes share the same surroundings (page header + tab bar), only the tab body differs (R1).
// Findings that motivated it (Docker QA, 2026-12-15): search input 4,751 px below the fold behind 38 cards;
// inputs look disabled; Enter in the URL box clears it and the confirm dialog never shows; install states
// differ per card family; "Install" wraps to "Insta / ll".
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { AddonsDiscoverTab } from "@app/components/packages/AddonsDiscoverTab.tsx";
import { PackageInstallConfirmDialog } from "@app/components/packages/PackageInstallConfirmDialog.tsx";
import { BTN, CONTROL, ItemRow, PageHeader, Section } from "@app/components/settings/kit/index.ts";
import { ThemeProvider } from "@app/components/settings/ThemeProvider.tsx";
import { I18nProvider } from "@app/lib/i18n/i18n.tsx";
import { createHostPrimitiveRegistry } from "@app/lib/plugins/host-primitives.tsx";
import { UiPrimitiveProvider } from "@rt/index.ts";
import { mdiCheck, mdiChevronDown, mdiChevronRight, mdiLink, mdiLoading, mdiMagnify, mdiPackageVariantClosed, mdiStar } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, Issue, type Fixtures, type Mock, Tap } from "mock-site/kit";
import { type ReactNode, useMemo, useState } from "react";
import data from "./packages.fixture.json";

const W = 1000;
const H = 780;
const primitives = createHostPrimitiveRegistry();

// -- Data (captured from the Docker dashboard) ---------------------------------------------------
interface Rec { id: string; source: string; displayName: string; description?: string; fallbackDescription?: string; status: string; version?: string; installed?: { scope: string | null } | null; unlocks?: string[] }
interface Pkg { name: string; description?: string; version?: string; downloads?: { weekly?: number }; types?: string[] }
const REC = (data.recommended as { recommended: Rec[] }).recommended;
const POPULAR = (data.popular as { packages: Pkg[] }).packages;
const WEB = (data.web as { packages: Pkg[] }).packages;
const npmName = (source: string) => source.replace(/^npm:/, "");
const REC_NAMES = new Set(REC.map((r) => npmName(r.source)));
const isMissing = (r: Rec) => !r.installed?.scope;
const SUGGESTED = REC.filter((r) => r.status === "strongly-suggested");
/** Missing strongly-suggested first, then the rest of the missing, then installed. */
const REC_SORTED = [...REC].sort((a, b) => rank(a) - rank(b));
function rank(r: Rec) { return (isMissing(r) ? 0 : 2) + (r.status === "strongly-suggested" ? 0 : 1); }
const MISSING_SUGGESTED = SUGGESTED.filter(isMissing).length;
const MISSING_ALL = REC.filter(isMissing).length;
const fmtWeekly = (n?: number) => (n == null ? "" : n >= 1000 ? `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k/wk` : `${n}/wk`);
const recDesc = (r: Rec) => r.description || r.fallbackDescription || "";

/** One unified entry for every list (recommended or npm). */
interface Entry { name: string; desc: string; type: string; weekly?: number; recommended?: "suggested" | "optional"; installed?: boolean }
const WEEKLY = new Map([...POPULAR, ...WEB].map((p) => [p.name, p.downloads?.weekly]));
const fromRec = (r: Rec): Entry => ({ name: npmName(r.source), desc: recDesc(r), type: "extension", weekly: WEEKLY.get(npmName(r.source)), recommended: r.status === "strongly-suggested" ? "suggested" : "optional", installed: !isMissing(r) });
const fromPkg = (p: Pkg): Entry => ({ name: p.name, desc: p.description ?? "", type: p.types?.[0] ?? "package", weekly: p.downloads?.weekly, recommended: REC_NAMES.has(p.name) ? "optional" : undefined });
const TYPES = [
  { id: "", label: "All" },
  { id: "extension", label: "Extensions" },
  { id: "skill", label: "Skills" },
  { id: "theme", label: "Themes" },
  { id: "prompt", label: "Prompts" },
  { id: "dashboard-plugin", label: "Dashboard plugins" },
];
/** Search over the captured data: recommended matches pinned first, then npm results. */
function search(q: string, type: string): Entry[] {
  const needle = q.trim().toLowerCase();
  const hit = (e: Entry) => (!needle || e.name.toLowerCase().includes(needle) || e.desc.toLowerCase().includes(needle)) && (!type || e.type === type);
  const rec = REC_SORTED.map(fromRec).filter(hit);
  const pool = needle.includes("web") ? WEB : POPULAR;
  const seen = new Set(rec.map((e) => e.name));
  const npm = pool.map(fromPkg).filter((e) => !seen.has(e.name) && hit(e));
  return [...rec.map((e) => ({ ...e })), ...npm];
}

// -- Fixtures ------------------------------------------------------------------------------------
const fx = (): Fixtures => ({
  http: {
    "GET /api/packages/recommended": () => ({ success: true, data: data.recommended }),
    "GET /api/packages/search": (r) => {
      const q = r.url.searchParams.get("q") ?? "";
      const type = r.url.searchParams.get("type");
      const base = (q.toLowerCase().includes("web") ? data.web : data.popular) as { total: number; packages: Pkg[] };
      const packages = base.packages.filter((p) => (!type || p.types?.includes(type)) && (!q || `${p.name} ${p.description}`.toLowerCase().includes(q.toLowerCase())));
      return { success: true, data: { total: packages.length, packages } };
    },
  },
  har,
});

// -- Shared surroundings: page header + tab bar (identical on both sides) --------------------------
function Providers({ children }: { children: ReactNode }) {
  return (
    <UiPrimitiveProvider value={primitives}>
      <ThemeProvider>
        <I18nProvider>{children}</I18nProvider>
      </ThemeProvider>
    </UiPrimitiveProvider>
  );
}
const TAB = "focus-ring -mb-px border-b-2 px-3 py-2 text-[13px]";
function Surround({ children, phone }: { children: ReactNode; phone?: boolean }) {
  return (
    <Providers>
      <div className="overflow-y-auto bg-[var(--bg-primary)] text-[var(--text-primary)]" style={{ height: phone ? 760 : H, width: phone ? 375 : W }} data-testid="browse-scroller">
        <div className={phone ? "px-4 pt-4" : "px-8 pt-6"}>
          <PageHeader title="Add-ons" description="Plugins, extensions, skills and packages that add to pi or this dashboard." />
          <div role="tablist" aria-label="Add-ons" className="mb-4 flex gap-1 overflow-x-auto border-b border-[var(--border-secondary)]">
            <button type="button" role="tab" aria-selected={false} className={`${TAB} border-transparent text-[var(--text-secondary)]`}>Installed</button>
            <button type="button" role="tab" aria-selected={false} className={`${TAB} border-transparent text-[var(--text-secondary)]`}>Updates (1)</button>
            <button type="button" role="tab" aria-selected className={`${TAB} border-[var(--accent-primary)] font-semibold text-[var(--text-primary)]`}>Browse</button>
            <button type="button" role="tab" aria-selected={false} className={`${TAB} border-transparent text-[var(--text-secondary)]`}>Needs attention <span className="font-semibold text-[var(--severity-warning-fg)]">10</span></button>
          </div>
        </div>
        <div className={phone ? "px-4 pb-8" : "px-8 pb-8"}>{children}</div>
      </div>
    </Providers>
  );
}

// -- Unified parts --------------------------------------------------------------------------------
type InstallState = "idle" | "queued" | "running" | "done" | "error";
/** Full class strings (Tailwind only sees literal classes). */
const TONE = {
  info: "border-[var(--severity-info-border)] bg-[var(--severity-info-bg)] text-[var(--severity-info-fg)]",
  success: "border-[var(--severity-success-border)] bg-[var(--severity-success-bg)] text-[var(--severity-success-fg)]",
  error: "border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] text-[var(--severity-error-fg)]",
  neutral: "border-[var(--severity-neutral-border)] bg-[var(--severity-neutral-bg)] text-[var(--severity-neutral-fg)]",
  warning: "border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]",
} as const;
function Pill({ tone, icon, children }: { tone: keyof typeof TONE; icon?: string; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-0.5 whitespace-nowrap rounded-full border px-1.5 text-[11px] font-medium leading-[18px] ${TONE[tone]}`}>
      {icon && <Icon path={icon} size={0.45} aria-hidden />}
      {children}
    </span>
  );
}
const RecPill = ({ kind }: { kind: "suggested" | "optional" }) => <Pill tone={kind === "suggested" ? "warning" : "neutral"} icon={mdiStar}>{kind === "suggested" ? "Suggested" : "Recommended"}</Pill>;

/** ONE install control for every card family: same states, never wraps. */
function InstallAction({ state, onInstall, name }: { state: InstallState; onInstall?: () => void; name: string }) {
  const nowrap = `${BTN} whitespace-nowrap`;
  if (state === "queued") return <button type="button" disabled className={`${nowrap} opacity-70`} data-testid={`act-${name}`}>Queued</button>;
  if (state === "running") return <button type="button" disabled className={`${nowrap} opacity-90`} data-testid={`act-${name}`}><Icon path={mdiLoading} size={0.55} className="animate-spin" aria-hidden />Installing…</button>;
  if (state === "done") return <span className="flex items-center gap-1.5" data-testid={`act-${name}`}><Pill tone="success" icon={mdiCheck}>Installed</Pill><button type="button" className={nowrap}>Manage</button></span>;
  if (state === "error") return <span className="flex items-center gap-1.5" data-testid={`act-${name}`}><Pill tone="error">Failed</Pill><button type="button" className={nowrap} onClick={onInstall}>Retry</button></span>;
  return <button type="button" className={nowrap} onClick={onInstall} data-testid={`act-${name}`}>Install</button>;
}

/** Simulated queue: Install → Queued (if busy) → Installing… → Installed. Only for live review. */
function useInstallSim() {
  const [states, setStates] = useState<Record<string, InstallState>>({});
  const install = (name: string) => {
    setStates((s) => ({ ...s, [name]: "running" }));
    setTimeout(() => setStates((s) => ({ ...s, [name]: "done" })), 2200);
  };
  return { stateOf: (e: Entry): InstallState => states[e.name] ?? (e.installed ? "done" : "idle"), install };
}

function EntryRow({ e, state, onInstall }: { e: Entry; state: InstallState; onInstall: () => void }) {
  return (
    <ItemRow
      icon={mdiPackageVariantClosed}
      title={e.name}
      status={<>{e.recommended && <RecPill kind={e.recommended} />}{e.type !== "package" && <Pill tone="info">{e.type}</Pill>}</>}
      meta={<>{e.desc}{e.weekly != null && <span className="text-[var(--text-muted)]"> · {fmtWeekly(e.weekly)}</span>}</>}
      action={<InstallAction state={state} onInstall={onInstall} name={e.name} />}
      testId={`row-${e.name}`}
    />
  );
}

function SearchBox({ q, setQ, placeholder, testId = "browse-search" }: { q: string; setQ: (v: string) => void; placeholder: string; testId?: string }) {
  return (
    <label className="relative block">
      <span className="sr-only">Search packages</span>
      <Icon path={mdiMagnify} size={0.75} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
      <input
        type="search"
        value={q}
        onChange={(ev) => setQ(ev.target.value)}
        placeholder={placeholder}
        data-testid={testId}
        className="focus-ring min-h-[40px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-primary)] pl-10 pr-10 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
      />
      <kbd className="absolute right-3 top-1/2 -translate-y-1/2 rounded border border-[var(--border-secondary)] px-1.5 text-[11px] text-[var(--text-muted)]">/</kbd>
    </label>
  );
}
function TypeChips({ type, setType }: { type: string; setType: (t: string) => void }) {
  return (
    <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Package type">
      {TYPES.map((t) => (
        <button key={t.id} type="button" aria-pressed={type === t.id} onClick={() => setType(t.id)}
          className={`focus-ring min-h-[28px] rounded-full border px-2.5 text-[12px] font-medium ${type === t.id ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-text)]" : "border-[var(--border-secondary)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"}`}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** URL install, folded away at the bottom. Enter opens the confirm dialog; the text stays until confirmed. */
function UrlInstall({ open: open0 = false, value0 = "", confirm0 = false }: { open?: boolean; value0?: string; confirm0?: boolean }) {
  const [open, setOpen] = useState(open0);
  const [value, setValue] = useState(value0);
  const [confirm, setConfirm] = useState(confirm0);
  const submit = () => { if (value.trim()) setConfirm(true); };
  return (
    <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)]" data-testid="url-install">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="focus-ring flex min-h-[40px] w-full items-center gap-2 px-3 text-left text-[13px] font-semibold" data-testid="url-install-toggle">
        <Icon path={open ? mdiChevronDown : mdiChevronRight} size={0.7} aria-hidden />
        <Icon path={mdiLink} size={0.6} aria-hidden className="text-[var(--text-secondary)]" />
        Install from a package name or git URL
      </button>
      {open && (
        <form className="flex gap-2 px-3 pb-3" onSubmit={(ev) => { ev.preventDefault(); submit(); }}>
          <input value={value} onChange={(ev) => setValue(ev.target.value)} placeholder="npm:@scope/pkg  or  git:github.com/user/repo" aria-label="Package name or git URL" className={`${CONTROL} min-h-[36px] flex-1 bg-[var(--bg-primary)] font-mono`} data-testid="url-input" />
          <Tap><button type="submit" disabled={!value.trim()} className={`${BTN} whitespace-nowrap disabled:opacity-50`} data-testid="url-submit">Install…</button></Tap>
        </form>
      )}
      {confirm && (
        <PackageInstallConfirmDialog source={value} scope="global" lockScope="global" onConfirm={() => { setConfirm(false); setValue(""); }} onCancel={() => setConfirm(false)} />
      )}
    </div>
  );
}

// -- Variant A: search first ----------------------------------------------------------------------
function VariantA({ q0 = "", phone, rings }: { q0?: string; phone?: boolean; rings?: boolean }) {
  const [q, setQ] = useState(q0);
  const [type, setType] = useState("");
  const [showAll, setShowAll] = useState(false);
  const sim = useInstallSim();
  const results = useMemo(() => (q || type ? search(q, type) : []), [q, type]);
  const ring = (n: number, tip: string, el: ReactNode) => (rings ? <Fix n={n} tip={tip} block>{el}</Fix> : el);
  const recRows = showAll ? REC_SORTED : REC_SORTED.slice(0, 6);
  const popular = POPULAR.filter((p) => !REC_NAMES.has(p.name)).slice(0, 8).map(fromPkg);
  return (
    <Surround phone={phone}>
      <div className="sticky top-0 z-10 -mx-1 bg-[var(--bg-primary)] px-1 pb-3 pt-1" data-testid="search-bar">
        {ring(1, "Search first, pinned while scrolling", <div>
          <SearchBox q={q} setQ={setQ} placeholder="Search recommended and npm packages: name, keyword or feature" />
          <TypeChips type={type} setType={setType} />
        </div>)}
      </div>
      {q || type ? (
        <Section title={`${results.length} results${q ? ` for “${q}”` : ""}`} lead="One search over recommended and npm packages: recommended matches first, then npm by weekly downloads." testId="results">
          {results.slice(0, 30).map((e) => <EntryRow key={e.name} e={e} state={sim.stateOf(e)} onInstall={() => sim.install(e.name)} />)}
        </Section>
      ) : (
        <>
          {ring(2, "6 rows, the rest behind Show all", <Section
            title="Recommended for this dashboard"
            testId="rec-section"
            actions={<span className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]"><span className="max-sm:hidden">{MISSING_SUGGESTED} suggested missing</span><button type="button" className={`${BTN} whitespace-nowrap`}>Install {MISSING_SUGGESTED} suggested</button></span>}
          >
            {recRows.map((r) => { const e = fromRec(r); return <EntryRow key={e.name} e={e} state={sim.stateOf(e)} onInstall={() => sim.install(e.name)} />; })}
            <button type="button" onClick={() => setShowAll(!showAll)} className="focus-ring flex min-h-[36px] items-center gap-1 text-[13px] font-semibold text-[var(--accent-text)]" data-testid="rec-show-all">
              <Icon path={showAll ? mdiChevronDown : mdiChevronRight} size={0.6} aria-hidden />
              {showAll ? "Show fewer" : `Show all ${REC.length} recommended (${MISSING_ALL} not installed)`}
            </button>
          </Section>)}
          <Section title="Popular on npm" testId="popular-section">
            {popular.map((e) => <EntryRow key={e.name} e={e} state={sim.stateOf(e)} onInstall={() => sim.install(e.name)} />)}
          </Section>
        </>
      )}
      {ring(3, "URL install folded away", <UrlInstall />)}
    </Surround>
  );
}

// -- Variant B: store rail ------------------------------------------------------------------------
const RAIL = [
  { id: "rec", label: "Recommended", count: REC.length },
  { id: "popular", label: "Popular" },
  ...TYPES.slice(1).map((t) => ({ id: t.id, label: t.label })),
];
function VariantB() {
  const [cat, setCat] = useState("rec");
  const [q, setQ] = useState("");
  const sim = useInstallSim();
  const label = RAIL.find((r) => r.id === cat)?.label ?? "";
  const entries = useMemo(() => {
    const base = cat === "rec" ? REC_SORTED.map(fromRec) : cat === "popular" ? POPULAR.map(fromPkg) : search("", cat);
    const n = q.trim().toLowerCase();
    return n ? base.filter((e) => `${e.name} ${e.desc}`.toLowerCase().includes(n)) : base;
  }, [cat, q]);
  return (
    <Surround>
      <div className="flex gap-6">
        <Fix n={1} tip="Categories replace the card wall" block>
          <nav aria-label="Browse categories" className="sticky top-0 w-[180px] shrink-0 self-start" data-testid="browse-rail">
            {RAIL.map((r) => (
              <button key={r.id} type="button" aria-current={cat === r.id ? "page" : undefined} onClick={() => setCat(r.id)} data-testid={`cat-${r.id}`}
                className={`focus-ring flex min-h-[34px] w-full items-center justify-between rounded-md px-2.5 text-left text-[13px] ${cat === r.id ? "bg-[var(--bg-selected)] font-semibold text-[var(--text-primary)]" : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"}`}>
                <span className="flex items-center gap-1.5">{r.id === "rec" && <Icon path={mdiStar} size={0.55} aria-hidden className="text-[var(--severity-warning-fg)]" />}{r.label}</span>
                {"count" in r && r.count != null && <span className="text-[11px] text-[var(--text-muted)]">{r.count}</span>}
              </button>
            ))}
            <div className="my-2 border-t border-[var(--border-secondary)]" />
            <button type="button" className="focus-ring flex min-h-[34px] w-full items-center gap-1.5 rounded-md px-2.5 text-left text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"><Icon path={mdiLink} size={0.55} aria-hidden />From name or URL…</button>
          </nav>
        </Fix>
        <div className="min-w-0 flex-1">
          <div className="sticky top-0 z-10 bg-[var(--bg-primary)] pb-3">
            <Fix n={2} tip="Search scoped to the category" block>
              <SearchBox q={q} setQ={setQ} placeholder={`Search ${label.toLowerCase()}…`} />
            </Fix>
          </div>
          <div className="mb-2 flex items-center justify-between text-[12px] text-[var(--text-secondary)]">
            <span>{entries.length} {label.toLowerCase()}</span>
            {cat === "rec" && <button type="button" className={`${BTN} whitespace-nowrap`}>Install {MISSING_SUGGESTED} suggested</button>}
          </div>
          <div className="grid grid-cols-2 gap-2" data-testid="browse-grid">
            {entries.slice(0, 24).map((e) => (
              <div key={e.name} className="flex flex-col gap-1.5 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3">
                <div className="flex items-start justify-between gap-2">
                  <span className="truncate text-[13px] font-semibold">{e.name}</span>
                  {e.recommended && <RecPill kind={e.recommended} />}
                </div>
                <p className="line-clamp-2 text-[12px] text-[var(--text-secondary)]">{e.desc}</p>
                <div className="mt-auto flex items-center justify-between pt-1">
                  <span className="text-[11px] text-[var(--text-muted)]">{e.type !== "package" ? e.type : ""}{e.weekly != null ? ` · ${fmtWeekly(e.weekly)}` : ""}</span>
                  <InstallAction state={sim.stateOf(e)} onInstall={() => sim.install(e.name)} name={e.name} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Surround>
  );
}

// -- Variant C: catalog table ---------------------------------------------------------------------
function VariantC() {
  const [q, setQ] = useState("");
  const [onlyRec, setOnlyRec] = useState(false);
  const [onlyMissing, setOnlyMissing] = useState(false);
  const sim = useInstallSim();
  const rows = useMemo(() => search(q, "").filter((e) => (!onlyRec || e.recommended) && (!onlyMissing || !e.installed)), [q, onlyRec, onlyMissing]);
  const chip = (on: boolean, set: (v: boolean) => void, label: ReactNode, tid: string) => (
    <button type="button" aria-pressed={on} onClick={() => set(!on)} data-testid={tid}
      className={`focus-ring inline-flex min-h-[28px] items-center gap-1 rounded-full border px-2.5 text-[12px] font-medium ${on ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-text)]" : "border-[var(--border-secondary)] text-[var(--text-secondary)]"}`}>{label}</button>
  );
  return (
    <Surround>
      <div className="sticky top-0 z-10 bg-[var(--bg-primary)] pb-3">
        <Fix n={1} tip="One search, one list" block>
          <div>
            <SearchBox q={q} setQ={setQ} placeholder="Search recommended and npm packages" />
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {chip(onlyRec, setOnlyRec, <><Icon path={mdiStar} size={0.5} aria-hidden />Recommended</>, "chip-rec")}
              {chip(onlyMissing, setOnlyMissing, "Not installed", "chip-missing")}
              <span className="flex-1" />
              <button type="button" className={`${BTN} whitespace-nowrap`}>Install {MISSING_SUGGESTED} suggested</button>
            </div>
          </div>
        </Fix>
      </div>
      <Fix n={2} tip="Dense rows, recommended pinned first" block>
        <table className="w-full table-fixed border-separate border-spacing-0 overflow-hidden rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] text-[13px]" data-testid="catalog">
          <thead>
            <tr className="text-left text-[12px] text-[var(--text-secondary)]">
              <th className="w-[30%] border-b border-[var(--border-secondary)] px-3 py-2 font-semibold">Package</th>
              <th className="border-b border-[var(--border-secondary)] px-3 py-2 font-semibold">What it adds</th>
              <th className="w-[90px] border-b border-[var(--border-secondary)] px-3 py-2 font-semibold">Weekly</th>
              <th className="w-[150px] border-b border-[var(--border-secondary)] px-3 py-2 text-right font-semibold"><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 40).map((e) => (
              <tr key={e.name} className="align-middle hover:bg-[var(--bg-hover)]">
                <td className="border-b border-[var(--border-secondary)] px-3 py-2">
                  <div className="flex items-center gap-1.5"><span className="truncate font-semibold">{e.name}</span>{e.recommended && <Icon path={mdiStar} size={0.5} aria-label="Recommended" className={e.recommended === "suggested" ? "text-[var(--severity-warning-fg)]" : "text-[var(--text-muted)]"} />}</div>
                  <div className="text-[11px] text-[var(--text-muted)]">{e.type}</div>
                </td>
                <td className="truncate border-b border-[var(--border-secondary)] px-3 py-2 text-[12px] text-[var(--text-secondary)]">{e.desc}</td>
                <td className="border-b border-[var(--border-secondary)] px-3 py-2 text-[12px] text-[var(--text-muted)]">{fmtWeekly(e.weekly) || "–"}</td>
                <td className="border-b border-[var(--border-secondary)] px-3 py-2 text-right"><InstallAction state={sim.stateOf(e)} onInstall={() => sim.install(e.name)} name={e.name} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Fix>
      <div className="mt-4"><UrlInstall /></div>
    </Surround>
  );
}

// -- Current: the real tab body inside the same surroundings ---------------------------------------
function Current() {
  return (
    <Surround>
      <Issue n={1} tip="Search sits 4,751 px below 38 cards" block>
        <AddonsDiscoverTab />
      </Issue>
    </Surround>
  );
}

// -- Install-state and URL-install step views ------------------------------------------------------
const WEB_ACCESS = fromRec(REC.find((r) => r.displayName === "pi-web-access") ?? REC[0]);
const FLOWS = fromRec(REC.find((r) => r.displayName === "pi-flows") ?? REC[1]);
function StateView({ a, b, n, tip, error }: { a: InstallState; b: InstallState; n?: number; tip?: string; error?: boolean }) {
  const row = (e: Entry, s: InstallState, err?: boolean) => (
    <ItemRow icon={mdiPackageVariantClosed} title={e.name} status={e.recommended && <RecPill kind={e.recommended} />}
      meta={err ? <span className="text-[var(--severity-error-fg)]">npm ERR! 404 Not Found: {e.name}. Check the name, then retry.</span> : s === "running" ? "Installing… then every pi session reloads" : s === "queued" ? "Waiting for pi-flows to finish" : e.desc}
      action={<InstallAction state={s} name={e.name} />} />
  );
  const body = (
    <Section title="Recommended for this dashboard">
      {row(FLOWS, a)}
      {row(WEB_ACCESS, b, error)}
    </Section>
  );
  return <Surround>{n ? <Fix n={n} tip={tip ?? ""} block>{body}</Fix> : body}</Surround>;
}
function UrlStep({ open, value, confirm, n, tip }: { open?: boolean; value?: string; confirm?: boolean; n?: number; tip?: string }) {
  const el = <UrlInstall open={open} value0={value} confirm0={confirm} />;
  return <Surround>{n ? <Fix n={n} tip={tip ?? ""} block>{el}</Fix> : el}</Surround>;
}

/** The real settings overlay, used by the Locate walk. */
function Located({ phone }: { phone?: boolean }) {
  return <div style={{ height: phone ? 760 : H }}><SettingsPage page="add-ons" /></div>;
}

const mock: Mock = {
  title: "Add-ons - Browse tab rework",
  category: "Settings",
  locate: {
    page: <Located />,
    fixtures: fx,
    width: 1200,
    height: H,
    script: [
      { say: "Open the Browse tab", target: "addons-tab-discover", act: "click", expect: "addons-discover-tab" },
      { say: "the Browse tab", target: "addons-discover-tab", act: "spot" },
    ],
    phone: {
      page: <Located phone />,
      fixtures: fx,
      script: [
        { say: "Open the Browse tab", target: "addons-tab-discover", act: "click", expect: "addons-discover-tab" },
        { say: "the Browse tab", target: "addons-discover-tab", act: "spot" },
      ],
    },
  },
  frames: [
    {
      title: "Browse - A: search first",
      width: W,
      fixtures: fx,
      why: "Search moves to the top and stays pinned; Recommended shrinks to 6 one-line rows; URL install is folded.",
      current: <Current />,
      proposed: <VariantA rings />,
    },
    {
      title: "A - typing a query",
      width: W,
      fixtures: fx,
      why: "One search covers recommended and npm; results replace both lists, recommended matches pinned first.",
      script: [
        { say: "Type in the search", target: "browse-search", act: "type", text: "web", expect: "results" },
        { say: "Install pi-web-access", target: "act-pi-web-access", act: "click" },
        { say: "Progress sits on the row", target: "row-pi-web-access", act: "spot" },
      ],
      proposed: <VariantA />,
    },
    {
      title: "Browse - B: store rail",
      width: W,
      fixtures: fx,
      why: "A category rail (Recommended, Popular, types) replaces the wall; search is scoped to the open category.",
      script: [
        { say: "Open Skills", target: "cat-skill", act: "click" },
        { say: "Back to Recommended", target: "cat-rec", act: "click" },
        { say: "Compact cards, one install control", target: "browse-grid", act: "spot" },
      ],
      proposed: <VariantB />,
    },
    {
      title: "Browse - C: catalog table",
      width: W,
      fixtures: fx,
      why: "One dense list for recommended and npm alike, starred rows first, filter chips instead of sections.",
      script: [
        { say: "Only recommended", target: "chip-rec", act: "click" },
        { say: "Only not installed", target: "chip-missing", act: "click" },
        { say: "One list, one install control", target: "catalog", act: "spot" },
      ],
      proposed: <VariantC />,
    },
    {
      title: "Install states - every card family",
      why: "Today three card designs show three different state sets; proposed: one control, one meta line, Retry.",
      steps: [
        { label: "idle", proposed: <StateView a="idle" b="idle" /> },
        { label: "installing + queued", proposed: <StateView a="running" b="queued" n={1} tip="Busy and queued read differently" /> },
        { label: "installed", proposed: <StateView a="done" b="running" n={2} tip="Installed pill + Manage, no layout jump" /> },
        { label: "failed", proposed: <StateView a="done" b="error" error n={3} tip="Says why, offers Retry" /> },
      ],
    },
    {
      title: "Install from a name or git URL",
      why: "Today Enter clears the field and no dialog shows. Proposed: a form submit opens the confirm, text kept until confirmed.",
      steps: [
        { label: "folded", proposed: <UrlStep /> },
        { label: "typed", proposed: <UrlStep open value="npm:pi-simplify" n={1} tip="Enter or Install… both submit" /> },
        { label: "confirm", proposed: <UrlStep open value="npm:pi-simplify" confirm n={2} tip="Field keeps its text behind the dialog" /> },
      ],
    },
    {
      title: "Browse - A on a phone",
      phone: true,
      fixtures: fx,
      why: "One column: pinned search, chips wrap, rows keep one meta line and a 32 px action.",
      proposed: <VariantA phone />,
    },
  ],
};
export default mock;
