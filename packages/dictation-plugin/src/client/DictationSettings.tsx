/**
 * Settings › Plugins › Dictation (mockup frames 7 and 8). Everything about an engine
 * comes from its descriptor: this page names none. Saved through the host's Save Bar:
 * shared settings to the plugin config, secrets to the credential store, the device
 * override to this browser. See change: add-dictation-plugin.
 */
import {
  FieldShell,
  SelectField,
  SettingsGroup,
  SettingsNotice,
  SettingsStatusPill,
  type SettingsStatusTone,
  TextAreaField,
  TextField,
  ToggleField,
  usePluginConfig,
  useSettingsDraftSource,
  useT,
} from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiClose } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useRef, useState } from "react";
import { type MessageKey, tr } from "../messages.js";
import { type DictationConfig, NO_FALLBACK, parseDictationConfig } from "../shared/config.js";
import { assetsFor, type EngineDescriptor, type EngineProblem, type EngineSettingField, type EngineStatus } from "../shared/contract.js";
import { MAX_HINT_LENGTH, MAX_HINTS, splitHints } from "../shared/hints.js";
import { supportedLanguage } from "../shared/languages.js";
import { installModel, refreshStates, removeSecret, setSecret, useEngineStates } from "./api.js";
import { type DeviceOverride, readOverride, writeOverride } from "./choice.js";
import { CLIENT_ENGINES, type ClientEngine } from "./engines/index.js";
import { createAssetCache } from "./files.js";
import { languageName } from "./language-name.js";
import { parseShortcut } from "./shortcut.js";

const POLL_MS = 2_000;
const BUTTON =
  "focus-ring min-h-[32px] rounded border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50";

const STATE: Record<EngineStatus["state"], [SettingsStatusTone, MessageKey]> = {
  ready: ["success", "stateReady"],
  "needs-key": ["warning", "stateNeedsKey"],
  "needs-install": ["warning", "stateNeedsInstall"],
  installing: ["info", "stateInstalling"],
  error: ["error", "stateError"],
};
const PROBLEM: Record<EngineProblem, MessageKey> = {
  "store-locked": "problemStoreLocked",
  "key-refused": "problemKeyRefused",
  "key-lacks-permission": "problemKeyLacksPermission",
  "install-failed": "problemInstallFailed",
  "provider-unreachable": "problemProviderUnreachable",
  "quota-exceeded": "problemQuotaExceeded",
};

type T = ReturnType<typeof useT>;
const NO_SETTINGS = {};
const secretId = (engine: string, key: string) => `${engine}.${key}`;

interface Draft extends Omit<DictationConfig, "hints"> {
  /** As typed. */
  hints: string;
  device: DeviceOverride;
  /** New values of secret fields, by engine and key. */
  secrets: Record<string, string>;
}

const draftOf = (config: DictationConfig): Draft => ({ ...config, hints: config.hints.join(", "), device: readOverride(), secrets: {} });

/** Store the secret fields that got a new value. False when the server refused one. */
async function saveSecrets(engines: readonly ClientEngine[], secrets: Draft["secrets"]): Promise<boolean> {
  for (const { descriptor } of engines) {
    for (const { kind, key } of descriptor.settings) {
      const value = secrets[secretId(descriptor.id, key)]?.trim();
      if (kind === "secret" && value && !(await setSecret(descriptor.id, key, value))) return false;
    }
  }
  return true;
}

async function saveConfig(config: DictationConfig): Promise<void> {
  const res = await fetch("/api/config/plugins/dictation", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(config),
  });
  if (!res.ok) throw new Error(`dictation config save failed (${res.status})`);
}

/** Write everything the draft changed; throws with a technical reason when the server refused. */
async function saveDraft(engines: readonly ClientEngine[], { device, secrets, hints, ...shared }: Draft, onRefused: () => void): Promise<void> {
  if (!(await saveSecrets(engines, secrets))) {
    onRefused();
    throw new Error("the key was not stored");
  }
  await saveConfig({ ...shared, hints: splitHints(hints) });
  writeOverride(device);
}

/** This device dictates with these from now on: have their files here before the first word. */
function loadChosen(engines: readonly ClientEngine[], draft: Draft, language: string): void {
  const byId = (id: string | undefined) => engines.find((e) => e.descriptor.id === id);
  const own = byId(draft.device.engine) ?? byId(draft.engine);
  for (const engine of new Set([own, byId(draft.fallback)])) if (engine) void loadHere(engine, draft.device.language || language, draft.engines[engine.descriptor.id] ?? {});
}

/** What stops the draft from being saved, per field. */
function problemsOf(t: T, draft: Draft): { hints: string | null; shortcut: string | null } {
  const hints = splitHints(draft.hints);
  const long = hints.find((h) => h.length > MAX_HINT_LENGTH);
  const tooMany = hints.length > MAX_HINTS ? tr(t, "hintsTooMany", { count: hints.length }) : null;
  return {
    hints: long ? tr(t, "hintTooLong", { word: long.slice(0, 20) }) : tooMany,
    shortcut: parseShortcut(draft.shortcut) ? null : tr(t, "shortcutInvalid"),
  };
}

export function DictationSettings({ engines = CLIENT_ENGINES }: { engines?: readonly ClientEngine[] }) {
  const t = useT();
  const raw = usePluginConfig();
  const config = parseDictationConfig(raw, engines[0]?.descriptor.id ?? "");
  const [edits, setEdits] = useState<Partial<Draft>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [needsOperate, setNeedsOperate] = useState(false);
  const saved = draftOf(config);
  const draft: Draft = { ...saved, ...edits };
  const edit = (change: Partial<Draft>) => {
    setSaveError(null);
    setEdits((e) => ({ ...e, ...change }));
  };

  const engine = engines.find((e) => e.descriptor.id === draft.engine) ?? engines[0]!;
  const { descriptor } = engine;
  const language = draft.language || navigator.language;
  const known = supportedLanguage(descriptor, language);
  const states = useEngineStates(known ?? language);
  const status = states.kind === "ok" ? states.engines[descriptor.id] : undefined;

  const problems = problemsOf(t, draft);

  const refused = () => setNeedsOperate(true);
  const commit = async () => {
    if (problems.hints || problems.shortcut) throw new Error(tr(t, "saveInvalid"));
    try {
      await saveDraft(engines, draft, refused);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
      throw new Error(tr(t, "saveFailed"));
    }
    setEdits({});
    await refreshStates(known ?? language);
    loadChosen(engines, draft, language);
  };
  useSettingsDraftSource({
    id: "plugin:dictation",
    isDirty: JSON.stringify(draft) !== JSON.stringify(saved),
    commit,
    reset: () => {
      setSaveError(null);
      setEdits({});
    },
  });

  const engineOptions = engines.map(({ descriptor: d }) => ({ value: d.id, label: `${d.label} (${tr(t, d.processing === "cloud" ? "cloud" : "onThisDevice")})` }));
  const languageOptions = (d: EngineDescriptor, current: string) => {
    const options = [...new Set(d.languages)].map((code) => ({ value: code, label: languageName(code) })).sort((a, b) => a.label.localeCompare(b.label));
    if (current && !d.languages.includes(current)) options.unshift({ value: current, label: supportedLanguage(d, current) ? languageName(current) : tr(t, "languageUnsupported", { language: languageName(current) }) });
    return options;
  };
  const setting = (key: string) => draft.engines[descriptor.id]?.[key] ?? "";
  const setSetting = (key: string, value: string) => edit({ engines: { ...draft.engines, [descriptor.id]: { ...draft.engines[descriptor.id], [key]: value } } });
  const deviceEngine = engines.find((e) => e.descriptor.id === draft.device.engine)?.descriptor ?? descriptor;
  const setDevice = (change: DeviceOverride) =>
    edit({ device: Object.fromEntries(Object.entries({ ...draft.device, ...change }).filter(([, v]) => v)) as DeviceOverride });

  return (
    <section data-testid="dictation-settings" className="space-y-3 pb-4 text-xs text-[var(--text-secondary)]">
      <p className="m-0">{tr(t, "settingsIntro")}</p>
      <Notices t={t} saveError={saveError} needsOperate={needsOperate} unreachable={states.kind === "unreachable"} onRetry={() => void refreshStates(known ?? language)} />

      <SettingsGroup title={tr(t, "groupEngine")} testId="dictation-group-engine" meta={<StatusPill t={t} status={known ? status : undefined} />}>
        <SelectField label={tr(t, "engine")} hint={null} value={descriptor.id} options={engineOptions} onChange={(v) => edit({ engine: v })} testIds={{ control: "dictation-engine" }} />
        <p className="m-0" data-testid="dictation-engine-facts">
          {factsOf(t, descriptor)}
        </p>
        {status?.reason && (
          <SettingsNotice tone="error" testId="dictation-engine-problem">{tr(t, PROBLEM[status.reason], { engine: descriptor.label })}</SettingsNotice>
        )}
        {descriptor.settings.map((field) => (
          <EngineField
            key={field.key}
            t={t}
            engine={descriptor.id}
            field={field}
            keySource={status?.keySource}
            value={field.kind === "secret" ? (draft.secrets[secretId(descriptor.id, field.key)] ?? "") : setting(field.key)}
            onChange={(v) => (field.kind === "secret" ? edit({ secrets: { ...draft.secrets, [secretId(descriptor.id, field.key)]: v } }) : setSetting(field.key, v))}
            onRemove={async () => {
              if (!(await removeSecret(descriptor.id, field.key).catch(() => false))) refused();
              await refreshStates(known ?? language);
            }}
          />
        ))}
        <SelectField
          label={tr(t, "language")}
          hint={null}
          value={draft.language}
          options={[{ value: "", label: tr(t, "languageBrowser", { language: languageName(navigator.language) }) }, ...languageOptions(descriptor, draft.language)]}
          onChange={(v) => edit({ language: v })}
          testIds={{ control: "dictation-language" }}
        />
        {descriptor.mixesLanguages && (
          <MoreLanguages t={t} options={languageOptions(descriptor, "").filter((o) => o.value !== known)} value={draft.moreLanguages} onChange={(v) => edit({ moreLanguages: v })} />
        )}
        {known && assetsFor(descriptor, known) && <ModelField t={t} engine={engine} settings={draft.engines[descriptor.id] ?? NO_SETTINGS} language={known} status={status} onRefused={refused} />}
      </SettingsGroup>

      <SettingsGroup title={tr(t, "groupDevice")} testId="dictation-group-device">
        <SelectField
          label={tr(t, "deviceEngine")}
          hint={tr(t, "deviceHint")}
          value={engines.some((e) => e.descriptor.id === draft.device.engine) ? (draft.device.engine ?? "") : ""}
          options={[{ value: "", label: tr(t, "sameAsAbove") }, ...engineOptions]}
          onChange={(v) => setDevice({ engine: v })}
          testIds={{ control: "dictation-device-engine" }}
        />
        <SelectField
          label={tr(t, "deviceLanguage")}
          hint={null}
          value={draft.device.language ?? ""}
          options={[{ value: "", label: tr(t, "sameAsAbove") }, ...languageOptions(deviceEngine, draft.device.language ?? "")]}
          onChange={(v) => setDevice({ language: v })}
          testIds={{ control: "dictation-device-language" }}
        />
      </SettingsGroup>

      <SettingsGroup title={tr(t, "groupFallback")} testId="dictation-group-fallback">
        <SelectField
          label={tr(t, "fallback")}
          hint={tr(t, "fallbackHint")}
          value={draft.fallback}
          options={[{ value: NO_FALLBACK, label: tr(t, "fallbackNone") }, ...engineOptions.filter((o) => o.value !== descriptor.id)]}
          onChange={(v) => edit({ fallback: v })}
          testIds={{ control: "dictation-fallback" }}
        />
      </SettingsGroup>

      <SettingsGroup title={tr(t, "groupHints")} testId="dictation-group-hints">
        <TextAreaField label={tr(t, "hints")} hint={tr(t, "hintsHint")} error={problems.hints} value={draft.hints} onChange={(v) => edit({ hints: v })} testIds={{ control: "dictation-hints", error: "dictation-hints-error" }} />
        <ToggleField label={tr(t, "contextHints")} hint={null} value={draft.contextHints} onChange={(v) => edit({ contextHints: v })} testIds={{ control: "dictation-context-hints" }} />
      </SettingsGroup>

      <SettingsGroup title={tr(t, "groupKeys")} testId="dictation-group-keys">
        <TextField label={tr(t, "shortcut")} hint={tr(t, "shortcutHint")} error={problems.shortcut} value={draft.shortcut} onChange={(v) => edit({ shortcut: v })} testIds={{ control: "dictation-shortcut" }} />
      </SettingsGroup>
    </section>
  );
}

function Notices({ t, saveError, needsOperate, unreachable, onRetry }: { t: T; saveError: string | null; needsOperate: boolean; unreachable: boolean; onRetry: () => void }) {
  return (
    <>
      {saveError !== null && <SettingsNotice tone="error" testId="dictation-save-error" details={saveError}>{tr(t, "saveFailed")}</SettingsNotice>}
      {needsOperate && <SettingsNotice tone="warning" testId="dictation-needs-operate">{tr(t, "needsOperate")}</SettingsNotice>}
      {unreachable && (
        <SettingsNotice tone="warning" testId="dictation-status-unreachable" onRetry={onRetry}>{tr(t, "statusUnreachable")}</SettingsNotice>
      )}
    </>
  );
}

/** An engine's own sentences (translated when the catalog has them) plus what its flags mean. */
function factsOf(t: T, d: EngineDescriptor): string {
  return [
    ...d.notes.map((note, i) => t(`${d.id}.note${i}`, undefined, note)),
    tr(t, "engineLanguages", { count: d.languages.length }),
    tr(t, d.mixesLanguages ? "mixes" : "oneLanguage"),
    ...(d.acceptsHints ? [] : [tr(t, "noHints")]),
  ].join(" ");
}

function StatusPill({ t, status }: { t: T; status: EngineStatus | undefined }) {
  const [tone, key] = status ? STATE[status.state] : (["neutral", "stateUnknown"] as const);
  return <SettingsStatusPill tone={tone} testId="dictation-engine-state">{tr(t, key)}</SettingsStatusPill>;
}

function EngineField({ t, engine, field, keySource, value, onChange, onRemove }: {
  t: T;
  engine: string;
  field: EngineSettingField;
  keySource: EngineStatus["keySource"];
  value: string;
  onChange: (value: string) => void;
  onRemove: () => void;
}) {
  const name = `${engine}.${field.key}`;
  const label = t(`${name}.label`, undefined, field.label);
  const testIds = { control: `dictation-field-${field.key}` };
  if (field.kind === "select") return <SelectField label={label} hint={null} value={value || (field.options[0]?.value ?? "")} options={[...field.options]} onChange={onChange} testIds={testIds} />;
  const hint = field.hint ? t(`${name}.hint`, undefined, field.hint) : null;
  if (field.kind === "text") return <TextField label={label} hint={hint} value={value} onChange={onChange} testIds={testIds} />;
  return (
    <>
      <TextField
        label={label}
        hint={keySource ? <>{tr(t, keySource === "store" ? "keySetStore" : "keySetEnvironment")} {hint}</> : hint}
        type="password"
        autoComplete="new-password"
        placeholder={keySource ? tr(t, "keyPlaceholder") : undefined}
        value={value}
        onChange={onChange}
        testIds={testIds}
      />
      {keySource === "store" && (
        <button type="button" className={BUTTON} data-testid={`dictation-remove-${field.key}`} onClick={onRemove}>{tr(t, "removeKey")}</button>
      )}
    </>
  );
}

function MoreLanguages({ t, options, value, onChange }: { t: T; options: { value: string; label: string }[]; value: string[]; onChange: (value: string[]) => void }) {
  return (
    <>
      <SelectField
        label={tr(t, "moreLanguages")}
        hint={tr(t, "moreLanguagesHint")}
        value=""
        options={[{ value: "", label: tr(t, "addLanguage") }, ...options.filter((o) => !value.includes(o.value))]}
        onChange={(v) => v && onChange([...value, v])}
        testIds={{ control: "dictation-more-languages" }}
      />
      {value.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {value.map((code) => (
            <li key={code}>
              <button type="button" className={`${BUTTON} inline-flex items-center gap-1`} aria-label={tr(t, "removeLanguage", { language: languageName(code) })} onClick={() => onChange(value.filter((v) => v !== code))}>
                {languageName(code)} <Icon path={mdiClose} size={0.5} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Fetch an on-device engine's files into this browser. False when it could not. */
async function loadHere(engine: ClientEngine, language: string, settings: Readonly<Record<string, string>>): Promise<boolean> {
  const code = supportedLanguage(engine.descriptor, language);
  if (!code || !engine.client.preload) return true;
  return engine.client.preload({ languages: [code], settings }, createAssetCache(engine.descriptor)).then(
    () => true,
    () => false,
  );
}

/** Two steps, shown apart: the server has the model, and this browser has it. */
function ModelField({ t, engine, settings, language, status, onRefused }: { t: T; engine: ClientEngine; settings: Readonly<Record<string, string>>; language: string; status: EngineStatus | undefined; onRefused: () => void }) {
  const size = Math.round((assetsFor(engine.descriptor, language) ?? []).reduce((n, a) => n + a.bytes, 0) / 1e6);
  const [here, setHere] = useState<"unknown" | "missing" | "loading" | "ready" | "failed">("unknown");
  const installing = status?.state === "installing";
  const asked = useRef(false);

  const settingsKey = JSON.stringify(settings);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `settings` is a new object on every render, `settingsKey` is its value
  useEffect(() => {
    let live = true;
    setHere("unknown");
    void engine.client.readyOffline?.({ languages: [language], settings }, createAssetCache(engine.descriptor)).catch(() => false).then((ready) => {
      if (live) setHere(ready ? "ready" : "missing");
    });
    return () => {
      live = false;
    };
  }, [engine, language, settingsKey]);

  useEffect(() => {
    if (!installing) return;
    const timer = setInterval(() => void refreshStates(language), POLL_MS);
    return () => clearInterval(timer);
  }, [installing, language]);

  const load = async () => {
    setHere("loading");
    setHere((await loadHere(engine, language, settings)) ? "ready" : "failed");
  };
  // The user asked for the download here, so this device wants the model too.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the server gets ready
  useEffect(() => {
    if (status?.state !== "ready" || !asked.current) return;
    asked.current = false;
    void load();
  }, [status?.state]);

  const install = async () => {
    asked.current = true;
    if (!(await installModel(engine.descriptor.id, language).catch(() => false))) {
      asked.current = false;
      onRefused();
    }
    await refreshStates(language);
  };
  const failed = status?.reason === "install-failed";
  return (
    <FieldShell
      label={tr(t, "model", { language: languageName(language) })}
      hint={here === "ready" ? tr(t, "loadedHere") : here === "failed" ? tr(t, "loadHereFailed") : tr(t, "modelHint")}
      control={({ id, describedBy }) =>
        status?.state === "ready" ? (
          <button id={id} aria-describedby={describedBy} type="button" className={BUTTON} data-testid="dictation-load-here" disabled={here === "loading" || here === "ready"} onClick={() => void load()}>
            {tr(t, here === "loading" ? "loadingHere" : "loadHere")}
          </button>
        ) : (
          <button id={id} aria-describedby={describedBy} type="button" className={BUTTON} data-testid="dictation-download" disabled={installing} onClick={() => void install()}>
            {tr(t, installing ? "downloading" : failed ? "downloadAgain" : "download", { size })}
          </button>
        )
      }
    />
  );
}
