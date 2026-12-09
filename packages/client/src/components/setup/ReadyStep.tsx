import { SettingsNotice } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiAlertCircleOutline, mdiCheckCircle, mdiLoading } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { BTN, BTN_PRIMARY } from "../settings/kit/index.js";
import { type PresetId, TRUST_PRESETS } from "../settings/trust-presets.js";
import { hasProjectFolder } from "./setup-env-store.js";
import { isSetupFinished, type SetupStepId } from "./setup-model.js";
import { SETUP_PROVIDERS } from "./setup-providers.js";
import { CARD, H2, ITEM_TITLE, LEAD } from "./setup-ui.js";
import type { SetupState } from "./useSetupState.js";

function CheckRow({ ok, title, detail, fix, onFix }: { ok: boolean; title: string; detail: string; fix?: string; onFix?: () => void }) {
  return (
    <li className="flex items-start gap-3 py-2.5">
      <Icon
        path={ok ? mdiCheckCircle : mdiAlertCircleOutline}
        size={0.8}
        aria-hidden
        className={`mt-0.5 shrink-0 ${ok ? "text-[var(--severity-success-fg)]" : "text-[var(--severity-warning-fg)]"}`}
      />
      <div className="min-w-0 flex-1">
        <div className={ITEM_TITLE}>{title}</div>
        <div className="text-[12px] text-[var(--text-secondary)]">{detail}</div>
      </div>
      {!ok && fix && <button type="button" className={BTN} onClick={onFix} data-testid={`setup-fix-${fix.toLowerCase().replace(/\s+/g, "-")}`}>{fix}</button>}
    </li>
  );
}

/**
 * Ready: a row is ticked only for a verified state. "Start your first session" needs a connected
 * provider and a folder (pinned or in a workspace). See change: redesign-settings-ux-and-onboarding.
 */
export function ReadyStep({ state, preset, providerSkipped, addedFolder, pairedLabel, tunnelOn, onGo }: {
  state: SetupState;
  preset: PresetId;
  providerSkipped: boolean;
  /** Folder added in this setup run, with its "Trust this folder" choice. */
  addedFolder: { path: string; trust: boolean } | null;
  pairedLabel: string | null;
  tunnelOn: boolean;
  onGo: (step: SetupStepId) => void;
}) {
  const { done, connected, untested, env, defaultModel } = state;
  const [started, setStarted] = useState(false);
  const prov = connected[0];
  const provName = prov ? SETUP_PROVIDERS.find((p) => p.catalogueId === prov.id)?.short ?? prov.name : "";
  const folderOk = hasProjectFolder(env) || !!addedFolder;
  const can = done.provider && folderOk;
  const startCwd = addedFolder?.path ?? env.firstFolder ?? env.pinned[0];
  const modelLabel = defaultModel?.split("/").slice(1).join("/") || defaultModel || "";
  const presetCopy = TRUST_PRESETS.find((p) => p.id === preset) ?? TRUST_PRESETS[0];
  const providerDetail = prov
    ? `${provName} connected · ${prov.count} models available (tested)`
    : providerSkipped
      ? "Skipped. pi cannot answer until a provider is connected."
      : untested.length > 0
        ? "Not tested."
        : "Not connected yet.";
  return (
    <div data-testid="setup-ready">
      <h1 className={H2}>{started ? "Your first session is starting" : "You're ready"}</h1>
      <p className={LEAD}>{isSetupFinished({ ...done, folder: folderOk }) ? "Setup is finished." : "Only checked steps are ticked."}</p>
      <ul data-testid="setup-summary" className={`${CARD} mt-4 divide-y divide-[var(--border-secondary)] py-1`}>
        <CheckRow ok title={i18nT("setup.readyStep.thisComputerIsUnlocked", undefined, "This computer is unlocked")} detail={i18nT("setup.readyStep.youOpenedTheDashboardHere", undefined, "You opened the dashboard here with pi-dashboard open.")} />
        <CheckRow ok title={presetCopy.title} detail={presetCopy.changes[0]} />
        <CheckRow ok={done.provider} title={i18nT("setup.readyStep.modelProvider", undefined, "Model provider")} detail={providerDetail} fix={untested.length > 0 ? "Test" : "Connect"} onFix={() => onGo("provider")} />
        <CheckRow
          ok={done.model}
          title={i18nT("setup.readyStep.defaultModel", undefined, "Default model")}
          detail={done.model ? `${modelLabel} for new sessions` : done.provider ? "Not chosen yet." : "Needs a model provider first."}
          fix={done.provider ? "Choose" : undefined}
          onFix={() => onGo("model")}
        />
        <CheckRow
          ok={folderOk}
          title={i18nT("setup.readyStep.projectFolder", undefined, "Project folder")}
          detail={
            addedFolder
              ? `${addedFolder.path} added. Extensions start automatically: ${addedFolder.trust ? "yes" : "no"}.`
              : env.pinned[0]
                ? `${env.pinned[0]} is added.`
                : folderOk
                  ? "Folder in a workspace."
                  : "No folder is added yet."
          }
          fix="Add folder"
          onFix={() => onGo("folder")}
        />
        {preset !== "local" && (
          <CheckRow
            ok={!!pairedLabel}
            title={i18nT("setup.readyStep.phoneOptional", undefined, "Phone (optional)")}
            detail={pairedLabel ? `${pairedLabel} is paired.` : preset === "anywhere" && !tunnelOn ? "Optional. Pair later in Settings › Security & access › Remote access once the tunnel is on." : "Optional. Not counted in setup."}
            fix="Pair"
            onFix={() => onGo("phone")}
          />
        )}
      </ul>
      {!can && (
        <div className="mt-3"><SettingsNotice tone="warning">{i18nT("setup.readyStep.connectAModelAndAdd", undefined, "Connect a model and add a folder to start a session. Both are one click from here.")}</SettingsNotice></div>
      )}
      <div className="mt-4">
        {started ? (
          <div role="status" data-testid="setup-started" className="inline-flex items-center gap-2 text-[14px] font-semibold text-[var(--severity-success-fg)]">
            <Icon path={mdiLoading} size={0.7} aria-hidden className="animate-spin" />Opening {modelLabel || "your default model"} in {startCwd}…
          </div>
        ) : (
          <button
            type="button"
            data-testid="setup-start"
            disabled={!can || !startCwd}
            onClick={() => { setStarted(true); if (startCwd) env.startSession?.(startCwd); }}
            className={`${BTN_PRIMARY} w-full justify-center disabled:opacity-50 sm:w-auto`}
          >
            Start your first session
          </button>
        )}
      </div>
    </div>
  );
}
