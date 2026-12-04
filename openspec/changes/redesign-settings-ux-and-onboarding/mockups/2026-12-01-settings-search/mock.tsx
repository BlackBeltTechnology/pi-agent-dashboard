// Settings SEARCH (audit F18): designed in the archived mockup `settings-search`
// (openspec/changes/archive/2026-11-23-narrow-branch-link-hit-area/mockups/settings-search), never shipped.
// Follows that design's notes: a REAL search box at the top of the nav rail (combobox + listbox);
// while a query is active the PAGE LIST IS REPLACED BY GROUPED RESULTS IN THE RAIL; the page you
// were on stays open; Enter/click navigates and pulses the field; Esc/clear brings the page list back.
// There is no separate search screen. Rail search itself = shared `RailSearch` (@locate/settings-next.tsx).
// Current = the REAL SettingsPanel (no search, 46 items).
// Feature map: search index = NEXT_GROUPS pages + ADDON_PAGES + ~70 real fields/keys below.
//   `/` or Cmd/Ctrl+K focuses the box · keyword matches say why ("matches tunnel") · config keys match
//   · changed fields keep a dot · unsaved edits are guarded (Save / Discard / Stay) · folder scope
//   searches this folder first, then "Global" settings that affect folders.
import { ADDON_PAGES, Advanced, BTN, BTN_PRIMARY, FlashCtx, HelpTip, findItem, NEXT_GROUPS, NextPhone, NextSettings, NumberInput, PageHeader, Row, type SearchHit, Section, Select, Switch, TextInput } from "@locate/settings-next.tsx";
import { type Entry, INDEX, settingsSearch as search } from "@locate/settings-index.ts";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsStatusPill } from "@rt/settings-fields.tsx";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useContext, useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 760;

// ---------------------------------------------------------------------------------------------
// Search index. Real labels/keys from SettingsPanel, pi settings and plugin pages, plain-worded.
// ---------------------------------------------------------------------------------------------
// ---------------------------------------------------------------------------------------------
// Page bodies drawn from the index (STYLE LOCK rows; the flashed field rings via FlashCtx).
// ---------------------------------------------------------------------------------------------
function Field({ e }: { e: Entry }) {
  const [on, setOn] = useState(Boolean(e.value));
  const [num, setNum] = useState(String(e.value ?? ""));
  const [txt, setTxt] = useState(typeof e.value === "string" ? e.value : "");
  const [sel, setSel] = useState(e.options?.[0] ?? "");
  const status = e.changed ? <SettingsStatusPill tone="info">Changed</SettingsStatusPill> : undefined;
  const common = { label: e.label, help: e.hint, keyName: e.key, status, testId: e.id };
  if (e.type === "toggle") return <Row {...common}><Switch checked={on} onChange={setOn} label={e.label} /></Row>;
  if (e.type === "number") return <Row {...common}><NumberInput value={num} onChange={setNum} label={e.label} /></Row>;
  if (e.type === "select") return <Row {...common}><Select value={sel} onChange={setSel} options={e.options ?? []} label={e.label} /></Row>;
  if (e.type === "text") return <Row {...common}><TextInput value={txt} onChange={setTxt} label={e.label} width="w-56" /></Row>;
  return <Row {...common}><button type="button" className={BTN}>{e.id === "pair" ? "Pair a device" : "Open"}</button></Row>;
}

function PageBody({ page }: { page: string }) {
  const flash = useContext(FlashCtx);
  const f = findItem(page);
  const entries = INDEX.filter((e) => e.page === page);
  const normal = entries.filter((e) => e.section !== "Advanced");
  const adv = entries.filter((e) => e.section === "Advanced");
  return (
    <>
      <PageHeader title={f?.item.label ?? page} description={<>A sketch of this page from the search index.<HelpTip label="This sketch">Its own mock draws it in full.</HelpTip></>} />
      {[...new Set(normal.map((e) => e.section))].map((s) => (
        <Section key={s} title={s}>{normal.filter((e) => e.section === s).map((e) => <Field key={e.id} e={e} />)}</Section>
      ))}
      {adv.length > 0 && (
        <Advanced key={flash ?? "none"} count={adv.length} open={adv.some((e) => e.id === flash)}>
          {adv.map((e) => <Field key={e.id} e={e} />)}
        </Advanced>
      )}
    </>
  );
}

const PAGES: Record<string, ReactNode> = Object.fromEntries(
  [...new Set(INDEX.map((e) => e.page))].map((p) => [p, <PageBody key={p} page={p} />]),
);

function Guard() {
  return (
    <div role="alertdialog" aria-label="Unsaved changes" data-testid="search-guard" className="absolute inset-0 z-20 flex items-start justify-center bg-[var(--bg-primary)]/70 pt-24">
      <div className="w-[400px] max-w-[92%] rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 shadow-lg">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">Save your changes on Chat first?</h3>
        <p className="mt-1 text-[13px] text-[var(--text-secondary)]">2 changes on Chat are not saved yet.</p>
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" className={BTN}>Stay</button>
          <button type="button" className={BTN}>Discard</button>
          <button type="button" className={BTN_PRIMARY}>Save and go</button>
        </div>
      </div>
    </div>
  );
}

const frameOf = (n: ReactNode, h = H) => <div style={{ height: h }}>{n}</div>;
const shell = (o: { page?: string; q?: string; scope?: "global" | "folder"; dirty?: boolean; guard?: boolean } = {}) => (
  <NextSettings page={o.page ?? "chat"} pages={PAGES} setup={null} scope={o.scope} searchIndex={search} searchQuery={o.q}
    dirty={o.dirty ? ["chat"] : []} saveBar={o.dirty ? { kind: "dirty", count: 2 } : { kind: "clean" }} overlay={o.guard ? <Guard /> : undefined} />
);
const IN = '[data-testid="next-search"]';

/** Mock only: Esc in an EMPTY search box closes Settings (the existing url-routing shortcut). Esc with text is left to the rail (clears). */
function EscCloses({ children }: { children: ReactNode }) {
  const [closed, setClosed] = useState(false);
  if (closed) {
    return (
      <div role="status" data-testid="settings-closed" className="flex h-full flex-col items-center justify-center gap-1 bg-[var(--bg-primary)] text-[13px] text-[var(--text-secondary)]">
        <span className="font-semibold text-[var(--text-primary)]">Settings closed</span>
        <code className="font-mono text-[12px]">/settings/server → /</code>
      </div>
    );
  }
  return (
    <div className="h-full" onKeyDownCapture={(e) => {
      const t = e.target as HTMLInputElement;
      if (e.key === "Escape" && t.matches?.(IN) && t.value === "") { e.stopPropagation(); setClosed(true); }
    }}>{children}</div>
  );
}

const mock: Mock = {
  title: "Settings search - type in the rail, results replace the page list",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="general" />, fixtures, width: 1200, height: H,
    script: [{ say: "the Settings rail, where the search box goes", target: '[data-testid="settings-nav-rail"]', act: "spot" }],
    phone: { page: <SettingsPage page="general" />, fixtures, script: [{ say: "the Settings tab strip, where the search box goes", target: '[data-testid="settings-nav-rail"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Settings search - desktop", width: 1200, fixtures,
      why: "No search in 46 items (F18) -> type in the rail; results replace the page list; the open page stays put.",
      current: <Issue n={1} tip="No search (46 items)" block>{frameOf(<SettingsPage page="general" />)}</Issue>,
      proposed: <Fix n={1} tip="Results in the rail, page stays" block>{frameOf(shell({ q: "context bar" }))}</Fix>,
    },
    {
      title: "Settings search - tunnel (script)", width: 1200,
      why: "Type in place, arrows move, Enter opens the page and pulses the field; the page list comes back.",
      proposed: frameOf(shell()),
      script: [
        { say: "Type “tunnel” in the rail", target: IN, act: "type", text: "tunnel", expect: (d) => !!d.querySelector('[data-testid="search-hit-tunnel"]') },
        { say: "Results replace the page list", target: "next-search-results", act: "spot" },
        { say: "Move down", target: IN, act: "press", key: "ArrowDown" },
        { say: "Move back up", target: IN, act: "press", key: "ArrowUp" },
        { say: "Enter opens the page", target: IN, act: "press", key: "Enter", expect: (d) => !!d.querySelector('[data-flash="true"]') },
        { say: "The field pulses; the page list is back", target: '[data-flash="true"]', act: "spot" },
      ],
    },
    {
      title: "Settings search - config key (script)", width: 1200,
      why: "Config keys work too: bypassHosts lands in Overview › Advanced, opened for you (P2, P6).",
      proposed: frameOf(shell()),
      script: [
        { say: "Type a config key", target: IN, act: "type", text: "bypassHosts", expect: (d) => !!d.querySelector('[data-testid="search-hit-bypass-hosts"]') },
        { say: "Security & access › Overview › Advanced", target: "search-hit-bypass-hosts", act: "spot" },
        { say: "Pick it", target: "search-hit-bypass-hosts", act: "click", expect: (d) => !!d.querySelector('[data-flash="true"]') },
        { say: "Advanced opens, the field pulses", target: '[data-flash="true"]', act: "spot" },
      ],
    },
    {
      title: "Settings search - clear (script)", width: 1200,
      why: "Esc or the clear button returns the page list; nothing else moved.",
      proposed: frameOf(shell({ page: "server" })),
      script: [
        { say: "Type “heap”", target: IN, act: "type", text: "heap", expect: (d) => !!d.querySelector('[data-testid="next-search-results"]') },
        { say: "Esc clears", target: IN, act: "press", key: "Escape", expect: (d) => !d.querySelector('[data-testid="next-search-results"]') },
        { say: "The page list is back; Server still open", target: "next-rail", act: "spot" },
      ],
    },
    {
      title: "Settings search - Esc twice (script)", width: 1200,
      why: "Esc with text clears the box; Esc in the empty box closes Settings.",
      proposed: frameOf(<EscCloses>{shell({ page: "server" })}</EscCloses>),
      script: [
        { say: "Type “heap”", target: IN, act: "type", text: "heap", expect: (d) => !!d.querySelector('[data-testid="next-search-results"]') },
        { say: "Esc clears the text", target: IN, act: "press", key: "Escape", expect: (d) => !d.querySelector('[data-testid="next-search-results"]') },
        { say: "Empty box: Esc again closes Settings", target: IN, act: "press", key: "Escape", expect: (d) => !!d.querySelector('[data-testid="settings-closed"]') },
        { say: "Settings is closed", target: "settings-closed", act: "spot" },
      ],
    },
    {
      title: "Settings search - states", width: 1200,
      why: "Why a keyword matched; several pages; folder scope; unsaved guard; a miss that suggests words.",
      steps: [
        { label: "match reason + key", proposed: <Fix n={2} tip="Why it matched + the key" block>{frameOf(shell({ q: "oom" }), 640)}</Fix> },
        { label: "several pages", proposed: frameOf(shell({ q: "port" }), 640) },
        { label: "folder scope", proposed: <Fix n={3} tip="This folder first, then global" block>{frameOf(shell({ page: "session-cards", q: "card", scope: "folder" }), 640)}</Fix> },
        { label: "unsaved guard", proposed: <Fix n={4} tip="Save, discard or stay" block>{frameOf(shell({ dirty: true, q: "heap", guard: true }), 640)}</Fix> },
        { label: "no result", proposed: frameOf(shell({ q: "zzz" }), 640) },
      ],
    },
    {
      title: "Settings search - phone", phone: true, fixtures,
      why: "No search in a 46-tab strip -> the same box above the grouped list; results replace the list.",
      current: <Issue n={5} tip="No search in a 46-tab strip" block>{frameOf(<SettingsPage page="general" />)}</Issue>,
      proposed: <Fix n={5} tip="Same box, results in place" block>{frameOf(<NextPhone pages={PAGES} searchIndex={search} searchQuery="tunnel" />)}</Fix>,
    },
  ],
};
export default mock;
