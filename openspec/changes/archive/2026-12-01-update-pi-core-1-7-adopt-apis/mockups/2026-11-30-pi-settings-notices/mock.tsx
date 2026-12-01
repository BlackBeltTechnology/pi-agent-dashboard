// DECISION: pi settings page after pi 1.7 (design D2). Rows are the REAL `SettingRow` (PiSettingsRows.tsx) inside
// the page's own category <section> markup (PiSettingsPage.tsx:790-799), identical in both panes (R1).
//  - Current  = the SHIPPED schema rows (`PI_SETTINGS_SCHEMA`) fed the stored file exactly as `toForm` reads it today.
//  - Proposed = the planned schema: `showCacheMissNotices` replaced by four `notices.*` booleans, values read through
//               pi's legacy migration (stored leaf, else boolean legacy key, else default); `enableInstallTelemetry`
//               removed. Labels/hints follow pi 1.7 docs/settings.md "Notices". User decisions (2026-11-30):
//               the four rows sit under a "Notices" sub-heading with short labels; a row whose value comes from
//               the legacy key says so in its hint; Updates and privacy carries an info line about attribution.
// Fixture files are real pi settings shapes. See change: update-pi-core-1-7-adopt-apis (design D2; tasks 3.1-3.3).
import { SettingRow } from "@app/components/settings/PiSettingsRows.tsx";
import { PI_SETTINGS_SCHEMA, type PiSettingDef } from "@blackbelt-technology/pi-dashboard-shared/pi-settings-schema.js";
import { mdiInformationOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";

// ---------------------------------------------------------------- schemas

const shipped = (key: string): PiSettingDef => {
  const d = PI_SETTINGS_SCHEMA.find((x) => x.key === key);
  if (!d) throw new Error(`not in shipped schema: ${key}`);
  return d;
};
const notice = (leaf: string, label: string, hint: string): PiSettingDef =>
  ({ key: `notices.${leaf}`, kind: "bool", def: false, category: "model", label, hint }) as PiSettingDef;

const NOTICES: PiSettingDef[] = [
  notice("cacheMisses", "Cache misses", "Show a notice when a response re-bills a large part of the prompt cache, such as after a model switch or an idle gap"),
  notice("cacheWarming", "Cache warming", "Show the cost of cache warming requests"),
  notice("compactionCosts", "Compaction costs", "Show the cost of compactions and branch summaries"),
  notice("reasoningDrops", "Reasoning drops", "Show a notice when a provider drops reasoning items from a request"),
];
const MODEL_BEFORE = ["hideThinkingBlock"];
const MODEL_AFTER = ["cacheWarming", "thinkingBudgets.minimal", "thinkingBudgets.low"];

// ---------------------------------------------------------------- value reading

type Settings = Record<string, unknown>;
const leaf = (s: Settings, key: string): unknown => {
  const [a, b] = key.split(".");
  if (b === undefined) return s[a];
  const blk = s[a];
  return blk && typeof blk === "object" && !Array.isArray(blk) ? (blk as Settings)[b] : undefined;
};
const str = (v: unknown) => (v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

/** Proposed read: pi's migrateSettings rule (settings-manager.js:292-304). */
function noticeValue(s: Settings, key: string): string {
  const name = key.split(".")[1];
  const n = s.notices as Settings | undefined;
  if (n && Object.hasOwn(n, name)) return str(n[name]);
  return typeof s.showCacheMissNotices === "boolean" ? String(s.showCacheMissNotices) : "";
}

/** True when the shown value comes from the legacy key (leaf absent, boolean legacy present). */
function isDerived(s: Settings, key: string): boolean {
  const name = key.split(".")[1];
  const n = s.notices as Settings | undefined;
  return !(n && Object.hasOwn(n, name)) && typeof s.showCacheMissNotices === "boolean";
}
const DERIVED_HINT = "Value from the older showCacheMissNotices setting; pi replaces it with these four on its next save.";

// ---------------------------------------------------------------- real files

const LEGACY_ONLY: Settings = { defaultProvider: "anthropic", hideThinkingBlock: true, showCacheMissNotices: true, cacheWarming: "idle" };
const AFTER_PI_SAVE: Settings = {
  defaultProvider: "anthropic",
  hideThinkingBlock: true,
  cacheWarming: "idle",
  notices: { cacheMisses: false, cacheWarming: true, compactionCosts: true, reasoningDrops: true },
};
const OPTED_OUT: Settings = { collapseChangelog: true, enableInstallTelemetry: false, enableAnalytics: false };

// ---------------------------------------------------------------- page parts

function Category({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <section data-testid={`pi-settings-category-${id}`} className="rounded border border-[var(--border-primary)] bg-[var(--bg-secondary)] px-3 py-2">
      <h3 className="flex items-baseline gap-2 text-xs font-semibold text-[var(--text-primary)]">{label}</h3>
      {children}
    </section>
  );
}

/** A real SettingRow with local draft state, so Reset / toggles behave like the page's draft. */
function Row({ def, initial, derived }: { def: PiSettingDef; initial: string; derived?: boolean }) {
  const [v, setV] = useState(initial);
  // A derived value stops being derived once the user edits or resets the row (the save materialises it).
  const hint = derived && v === initial ? `${def.hint}. ${DERIVED_HINT}` : def.hint;
  return <SettingRow def={def} label={def.label} hint={hint} value={v} themes={[]} error={null} onChange={setV} />;
}

const plainRows = (s: Settings, keys: string[]) => keys.map((k) => <Row key={k} def={shipped(k)} initial={str(leaf(s, k))} />);

function ModelCategory({ file, side, issueTip, fixTip }: { file: Settings; side: "current" | "proposed"; issueTip: string; fixTip: string }) {
  return (
    <div className="w-full bg-[var(--bg-primary)] p-3">
      <Category id="model" label="Model and thinking">
        {plainRows(file, MODEL_BEFORE)}
        {side === "current" ? (
          <Issue n={1} tip={issueTip} block>
            <Row def={shipped("showCacheMissNotices")} initial={str(file.showCacheMissNotices)} />
          </Issue>
        ) : (
          <Fix n={1} tip={fixTip} block>
            <div role="group" aria-labelledby="pi-settings-subgroup-notices" data-testid="pi-settings-subgroup-notices">
              <h4 id="pi-settings-subgroup-notices" className="pt-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                Notices
              </h4>
              {NOTICES.map((d) => (
                <Row key={d.key} def={d} initial={noticeValue(file, d.key)} derived={isDerived(file, d.key)} />
              ))}
            </div>
          </Fix>
        )}
        {plainRows(file, MODEL_AFTER)}
      </Category>
    </div>
  );
}

function UpdatesCategory({ side }: { side: "current" | "proposed" }) {
  return (
    <div className="w-full bg-[var(--bg-primary)] p-3">
      <Category id="updates" label="Updates and privacy">
        {plainRows(OPTED_OUT, ["collapseChangelog"])}
        {side === "current" ? (
          <Issue n={1} tip="pi 1.7 ignores this key" block>
            <Row def={shipped("enableInstallTelemetry")} initial="false" />
          </Issue>
        ) : (
          <Fix n={1} tip="Row gone; info line says why" block>
            <div className="border-b border-[var(--border-primary)] py-2">
              <div
                data-testid="pi-settings-attribution-note"
                className="flex items-start gap-2 rounded border px-3 py-2 text-xs border-[var(--severity-info-border)] bg-[var(--severity-info-bg)] text-[var(--severity-info-fg)]"
              >
                <Icon path={mdiInformationOutline} size={0.6} className="mt-0.5 shrink-0" />
                <span className="min-w-0">
                  pi 1.7 removed install telemetry. It now always sends provider attribution headers (OpenRouter, NVIDIA NIM,
                  OpenCode); there is no setting to turn them off.
                </span>
              </div>
            </div>
          </Fix>
        )}
        {plainRows(OPTED_OUT, ["enableAnalytics", "warnings.anthropicExtraUsage"])}
      </Category>
    </div>
  );
}

// ---------------------------------------------------------------- page

const mock: Mock = {
  title: "pi settings - notices and telemetry (pi 1.7)",
  category: "Settings",
  change: "update-pi-core-1-7-adopt-apis",
  frames: [
    {
      title: "Model and thinking - legacy file",
      width: 860,
      why: "File holds only showCacheMissNotices: true. pi 1.7 turns all four notices on; the form must say so.",
      current: <ModelCategory file={LEGACY_ONLY} side="current" issueTip="One toggle pi no longer reads" fixTip="Notices group, legacy value + source" />,
      proposed: <ModelCategory file={LEGACY_ONLY} side="proposed" issueTip="" fixTip="Notices group, legacy value + source" />,
    },
    {
      title: "Model and thinking - after pi rewrote the file",
      width: 860,
      why: "pi migrated the file on its own save. Today the toggle shows Default while three notices are on.",
      current: <ModelCategory file={AFTER_PI_SAVE} side="current" issueTip="Shows Default; pi shows 3 notices" fixTip="" />,
      proposed: <ModelCategory file={AFTER_PI_SAVE} side="proposed" issueTip="" fixTip="Each notice shows its stored value" />,
    },
    {
      title: "Reset a legacy-derived notice",
      width: 860,
      why: "Reset returns the row to pi's default: the Changed marker and the Reset button disappear.",
      proposed: <ModelCategory file={LEGACY_ONLY} side="proposed" issueTip="" fixTip="Reset works on derived values" />,
      script: [
        { say: "Cache misses is On (from the legacy key)", target: "pi-settings-changed-notices.cacheMisses", act: "wait" },
        { say: "Reset to default", target: "pi-settings-reset-notices.cacheMisses", act: "click" },
        {
          say: "Default (off), no Changed marker",
          target: "pi-settings-row-notices.cacheMisses",
          act: "wait",
          expect: (d) => !d.querySelector('[data-testid="pi-settings-changed-notices.cacheMisses"]'),
        },
      ],
    },
    {
      title: "Updates and privacy - telemetry removed, attribution note",
      width: 860,
      why: "The user had opted out. The row goes and an info line says pi 1.7 always sends attribution headers.",
      current: <UpdatesCategory side="current" />,
      proposed: <UpdatesCategory side="proposed" />,
    },
    {
      title: "Model and thinking - phone",
      phone: true,
      why: "Rows stack at 375px; the four notices keep label, key, control, hint order.",
      current: <ModelCategory file={LEGACY_ONLY} side="current" issueTip="One toggle pi no longer reads" fixTip="" />,
      proposed: <ModelCategory file={LEGACY_ONLY} side="proposed" issueTip="" fixTip="Notices group, legacy value + source" />,
    },
  ],
};
export default mock;
