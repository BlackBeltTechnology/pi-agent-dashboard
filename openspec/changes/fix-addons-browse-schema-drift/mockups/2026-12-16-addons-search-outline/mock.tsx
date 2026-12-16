// Live mock: Add-ons > Browse polish after rework-addons-browse-tab (4 schema misses).
// Both panes render the REAL Settings > Add-ons page (`SettingsPage` -> `AddOnsPage` ->
// `UnifiedPackagesSection` -> `PackageBrowser` + `RecommendedExtensions`, then kit `Advanced`
// "Extension files"), scripted to open the Browse tab. Current = shipped code untouched.
// Proposed = same page; ONLY the ringed parts change, via a pane-scoped style + one portal:
//  1 search bar      -> ui-contract `input` row (ui-contract.md:223): --border-secondary + --bg-tertiary, accent border on focus
//  2 bulk install    -> split button [Install N suggested | v] + menu (menu/flyout recipe :214, precedent Settings > Tools [Install v]);
//                       "Install all missing" moves from the list bottom into the menu
//  3 "Show all 18"   -> disclosure recipe (:222): --text-primary label, --text-secondary chevron, no accent-blue link
//  4 URL install     -> kit `Advanced` look (S12: transparent card, 36px header, --text-secondary chevron) + the
//                       standard mb-5 gap, so it no longer fuses with "Extension files"
// App code stays untouched until PROMOTE. Fixtures: packages.fixture.json (copied from the rework-addons-browse-tab captures).

import { BTN } from "@app/components/settings/kit/index.ts";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { mdiChevronDown } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock, type ScriptStep } from "mock-site/kit";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import data from "./packages.fixture.json";

const W = 1200;
const H = 820;
const PH = 760;

interface Pkg { name: string; description?: string; types?: string[] }
interface Rec { status: string; activeInPi?: boolean }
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

const REC = (data.recommended as { recommended: Rec[] }).recommended;
const MISSING = REC.filter((r) => !r.activeInPi);
const MISSING_SUGGESTED = MISSING.filter((r) => r.status === "required" || r.status === "strongly-suggested");

// ---- Proposed: pane-scoped restyle (parts 1, 3, 4) + hide the parts the split button replaces (2) ----
const P = ".addons-fix";
const PROPOSED_CSS = `
${P} [data-testid="package-search-input"]{border-color:var(--border-secondary);background:var(--bg-tertiary)}
${P} [data-testid="package-search-input"]:focus{border-color:var(--accent-primary)}
${P} [data-testid="rec-install-suggested"],${P} [data-testid="rec-install-all-missing"]{display:none}
${P} span:has(> [data-testid="rec-install-suggested"]) > span:first-child{display:none}
${P} [data-testid="rec-show-all"]{color:var(--text-primary);gap:.5rem}
${P} [data-testid="rec-show-all"] svg{color:var(--text-secondary)}
${P} [data-testid="url-install"]{background:transparent;margin-bottom:1.25rem}
${P} [data-testid="url-install-toggle"]{min-height:36px}
${P} [data-testid="url-install-toggle"] svg{color:var(--text-secondary)}
`;

const MENU_ITEM = "flex w-full items-center gap-2 min-h-[36px] max-sm:min-h-[44px] px-3 text-left text-sm text-[var(--text-primary)] hover:bg-[var(--bg-hover)]";

/**
 * Part 2 bulk-install variants (menu/flyout recipe). Menu items are inert in the mock.
 *  A split  : [Install N suggested | v]  primary = suggested, chevron opens the menu
 *  B picker : [Install v]                one trigger, both choices only in the menu
 */
type Bulk = "split" | "picker";
function SplitInstall({ bulk }: { bulk: Bulk }) {
  const [open, setOpen] = useState(false);
  const s = MISSING_SUGGESTED.length;
  return (
    <span className="relative inline-flex">
      {bulk === "split" ? (
        <>
          <button type="button" className={`${BTN} whitespace-nowrap rounded-r-none`} data-testid="rec-install-primary">
            Install {s} suggested
          </button>
          <button
            type="button"
            aria-label="More install options"
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className={`${BTN} -ml-px rounded-l-none px-1.5`}
            data-testid="rec-install-menu"
          >
            <Icon path={mdiChevronDown} size={0.6} aria-hidden />
          </button>
        </>
      ) : (
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={`${BTN} whitespace-nowrap`}
          data-testid="rec-install-menu"
        >
          Install
          <Icon path={mdiChevronDown} size={0.6} aria-hidden />
        </button>
      )}
      {open && (
        <span role="menu" aria-label="Install recommended" data-testid="rec-install-menu-panel"
          className="absolute right-0 top-full z-40 mt-1 flex min-w-[220px] max-w-[320px] flex-col overflow-y-auto rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] py-1 shadow-lg">
          <button type="button" role="menuitem" className={`${MENU_ITEM} font-semibold bg-[var(--accent-soft)]`} onClick={() => setOpen(false)}>
            Install suggested <span className="ml-auto text-xs font-normal text-[var(--text-secondary)]">{s}</span>
          </button>
          <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => setOpen(false)}>
            Install all missing <span className="ml-auto text-xs text-[var(--text-secondary)]">{MISSING.length}</span>
          </button>
        </span>
      )}
    </span>
  );
}

/** Mounts SplitInstall next to the (hidden) shipped button once the real page renders it. */
function SplitInstallPortal({ root, bulk }: { root: React.RefObject<HTMLDivElement | null>; bulk: Bulk }) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const find = () => {
      const btn = el.querySelector('[data-testid="rec-install-suggested"]');
      const parent = btn?.parentElement;
      if (!parent) return;
      let h = parent.querySelector<HTMLElement>("[data-split-host]");
      if (!h) { h = document.createElement("span"); h.dataset.splitHost = ""; parent.appendChild(h); }
      setHost((cur) => (cur === h ? cur : h));
    };
    find();
    const mo = new MutationObserver(find);
    mo.observe(el, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [root]);
  return host ? createPortal(<SplitInstall bulk={bulk} />, host) : null;
}

function Page({ variant, phone, n, issue, fix, tall, bulk = "split" }: { variant: "current" | "proposed"; phone?: boolean; n: number; issue: string; fix: string; tall?: number; bulk?: Bulk }) {
  const ref = useRef<HTMLDivElement>(null);
  const page = (
    <div ref={ref} className={variant === "proposed" ? "addons-fix" : undefined} style={{ height: tall ?? (phone ? PH : H) }}>
      {variant === "proposed" ? <style>{PROPOSED_CSS}</style> : null}
      {variant === "proposed" ? <SplitInstallPortal root={ref} bulk={bulk} /> : null}
      <SettingsPage page="add-ons" />
    </div>
  );
  return variant === "current" ? <Issue n={n} tip={issue} block>{page}</Issue> : <Fix n={n} tip={fix} block>{page}</Fix>;
}

const OPEN: ScriptStep = { say: "Open the Browse tab", target: "addons-tab-discover", act: "click", expect: "package-search-input" };
/** Scroll a part into view inside the pane (the pane scroll guard keeps the reviewer's page still). */
const reveal = (id: string): ScriptStep => ({
  say: "Scroll to it", act: "wait",
  expect: (d) => { const el = d.querySelector(`[data-testid="${id}"]`); el?.scrollIntoView({ block: "center" }); return !!el; },
});
const noMenu = (d: Document) => !d.querySelector('[data-testid="rec-install-menu"]');
const S = {
  search: [OPEN, { say: "Browse search bar", target: "package-search-input", act: "spot" }] as ScriptStep[],
  typing: [OPEN, { say: "Type a query", target: "package-search-input", act: "type", text: "memory" }, { say: "Focused search bar", target: "package-search-input", act: "spot" }] as ScriptStep[],
  install: [
    OPEN,
    { say: "Open the install options", target: "rec-install-menu", act: "click", unless: noMenu, expect: "rec-install-menu-panel" },
    { say: "Bulk install", target: "rec-section", act: "spot" },
  ] as ScriptStep[],
  showAll: [OPEN, reveal("rec-show-all"), { say: "Show all", target: "rec-show-all", act: "spot" }] as ScriptStep[],
  bottom: [OPEN, reveal("url-install"), { say: "URL install + Extension files", target: "url-install", act: "spot" }] as ScriptStep[],
};

const T = {
  1: ["Search bar: --border-strong frame + --bg-primary fill (breaks ui-contract input row)", "Search bar: ui-contract input row, accent border on focus"],
  2: ["Two bulk buttons: Install N suggested in the header, Install all missing hidden at the list bottom", "One bulk-install control with a menu: Install suggested / Install all missing (counts in the menu; 'N suggested missing' text dropped)"],
  3: ["Show all N: accent-blue link-style collapse, used on no other settings page", "Show all N: disclosure recipe (neutral text, secondary chevron)"],
  4: ["URL install: hand-rolled filled box fused to the Extension files disclosure", "URL install: kit Advanced look + standard gap; two disclosures read as two"],
} as const;
const frame = (n: 1 | 2 | 3 | 4, title: string, script: ScriptStep[], why: string, phone?: boolean, tall?: number, bulk?: Bulk) => ({
  title, ...(phone ? { phone: true } : { width: W }), fixtures: fx, side: "both" as const, script, why,
  current: <Page variant="current" phone={phone} n={n} issue={T[n][0]} fix={T[n][1]} tall={tall} />,
  proposed: <Page variant="proposed" phone={phone} n={n} issue={T[n][0]} fix={T[n][1]} tall={tall} bulk={bulk} />,
});

const located = (h: number): ReactNode => <div style={{ height: h }}><SettingsPage page="add-ons" /></div>;

const mock: Mock = {
  title: "Add-ons Browse - schema polish",
  category: "Settings",
  locate: {
    page: located(H), fixtures: fx, width: W, height: H, script: S.search,
    phone: { page: located(PH), fixtures: fx, script: S.search },
  },
  frames: [
    frame(1, "1 Search bar - idle", S.search, "Search bar follows the ui-contract input row; no heavy outlined black slab."),
    frame(1, "1 Search bar - typing", S.typing, "While typing, the border turns accent."),
    frame(2, "2A Bulk install - split button", S.install, "A: [Install N suggested | v]. The common case is one click; Install all missing sits in the chevron menu.", false, undefined, "split"),
    frame(2, "2B Bulk install - single picker", S.install, "B: [Install v]. One neutral trigger; both choices (suggested / all missing, with counts) only in the menu.", false, undefined, "picker"),
    frame(3, "3 Show all", S.showAll, "List expansion uses the disclosure recipe like every other settings page."),
    frame(4, "4 URL install + Extension files", S.bottom, "Two separate standard disclosures with the standard gap.", false, 2400),
    frame(1, "Phone", S.search, "Same page at 375px.", true),
  ],
};
export default mock;
