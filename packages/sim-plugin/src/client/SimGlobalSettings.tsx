/**
 * SimGlobalSettings — `settings-section` slot: global SIM settings
 * (`<agent-dir>/sim/config.json`): global harness globs, delivery budget,
 * window N, auto-observe, web tool list. See change: add-self-improvement-memory.
 */
import { ToggleField } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import { useEffect, useState } from "react";
import type { SimGlobalConfig } from "../shared/types.js";
import { GlobsEditor } from "./GlobsEditor.js";
import { useSimT } from "./page-i18n.js";
import { fetchGlobalConfig, saveGlobalConfig } from "./sim-api.js";
import { BUTTON_PRIMARY, HEADING, INPUT } from "./ui.js";

export function SimGlobalSettings(): React.ReactElement {
  const t = useSimT();
  const [cfg, setCfg] = useState<SimGlobalConfig>();
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    fetchGlobalConfig().then(setCfg, (e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  if (!cfg) return <div className="text-[12px] text-[var(--text-tertiary)]">{error ?? t("loading", undefined, "Loading…")}</div>;
  const set = (patch: Partial<SimGlobalConfig>) => {
    setSaved(false);
    setCfg({ ...cfg, ...patch });
  };
  return (
    <form
      className="grid gap-3 max-w-2xl"
      data-testid="sim-global-settings"
      onSubmit={(e) => {
        e.preventDefault();
        const { invalid: _i, defaults: _d, ...patch } = cfg;
        saveGlobalConfig(patch).then(
          () => {
            setError(undefined);
            setSaved(true);
          },
          (err: unknown) => setError(err instanceof Error ? err.message : String(err)),
        );
      }}
    >
      <h3 className={HEADING}>{t("globalGlobs", undefined, "Global harness paths (relative to the agent dir)")}</h3>
      <GlobsEditor globs={cfg.harnessGlobs} onChange={(harnessGlobs) => set({ harnessGlobs })} testId="sim-global-globs" />
      <label className="grid gap-0.5 text-[12px] text-[var(--text-secondary)]">
        {t("budget", undefined, "Delivery budget per scope (bytes)")}
        <input type="number" min={1024} className={INPUT} value={cfg.deliveryBudget} onChange={(e) => set({ deliveryBudget: Number(e.target.value) })} />
      </label>
      <label className="grid gap-0.5 text-[12px] text-[var(--text-secondary)]">
        {t("windowN", undefined, "Observation window (sessions before / after)")}
        <input type="number" min={1} className={INPUT} value={cfg.windowN} onChange={(e) => set({ windowN: Number(e.target.value) })} />
      </label>
      <ToggleField
        label={t("autoObserve", undefined, "Read later sessions every hour")}
        hint={null}
        value={cfg.autoObserve}
        onChange={(autoObserve) => set({ autoObserve })}
        testIds={{ control: "sim-auto-observe" }}
      />
      <label className="grid gap-0.5 text-[12px] text-[var(--text-secondary)]">
        {t("webTools", undefined, "Web tools (records after these are withheld until reviewed), comma separated")}
        <input className={`${INPUT} font-mono`} value={cfg.webTools.join(", ")} onChange={(e) => set({ webTools: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} />
      </label>
      {error && (
        <p role="alert" className="text-[12px] text-[var(--severity-error-fg)]">
          {error}
        </p>
      )}
      <div className="flex items-center gap-2">
        <button type="submit" className={BUTTON_PRIMARY}>
          {t("save", undefined, "Save")}
        </button>
        {saved && <span className="text-[12px] text-[var(--severity-success-fg)]">{t("saved", undefined, "Saved")}</span>}
      </div>
    </form>
  );
}
