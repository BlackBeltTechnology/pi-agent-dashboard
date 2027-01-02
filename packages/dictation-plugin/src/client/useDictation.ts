/** Everything the mic control of one composer needs: choice, availability, dictation state, actions. See change: add-dictation-plugin. */
import { usePluginConfig } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { ComposerToolbarHandle } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import { useCallback, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import { type DictationConfig, parseDictationConfig } from "../shared/config.js";
import { usableHints } from "../shared/hints.js";
import { engineLanguages } from "../shared/languages.js";
import { fetchStates, prepareTicket, refreshStates, useEngineStates } from "./api.js";
import { AUDIO_SOURCES } from "./capture/browser-source.js";
import { type AudioSource, pickSource } from "./capture/source.js";
import { type Choice, engineProblem, readOverride, rememberedConfig, resolveChoice, type Unavailable, whyUnavailable, writeOverride } from "./choice.js";
import { controller } from "./controller.js";
import type { DictationPlan, DictationView, EngineRun } from "./dictation.js";
import { CLIENT_ENGINES, type ClientEngine } from "./engines/index.js";
import { createAssetCache } from "./files.js";

export interface DictationInput {
  composerKey: string;
  composer: ComposerToolbarHandle;
  /** Folder name and git branch of the composer; untrusted text. */
  context: readonly (string | undefined)[];
  engines?: readonly ClientEngine[];
  sources?: readonly AudioSource[];
}

export interface DictationState {
  config: DictationConfig;
  choice: Choice;
  unavailable: Unavailable | null;
  view: DictationView | null;
  /** Start, or stop and insert. */
  toggle(): void;
  cancel(): void;
  /** Look again at what made the microphone unavailable. */
  recheck(): void;
}

/** A failed engine often means a bad network: do not wait long to learn whether the fallback is ready. */
const FALLBACK_CHECK_MS = 3_000;

const settingsFor = (config: DictationConfig, engine: ClientEngine) => config.engines[engine.descriptor.id] ?? {};

async function isReadyOffline(engine: ClientEngine, languages: readonly string[], settings: Readonly<Record<string, string>>): Promise<boolean> {
  if (!languages.length || !engine.client.readyOffline) return false;
  return engine.client.readyOffline({ languages, settings }, createAssetCache(engine.descriptor)).catch(() => false);
}

export function useDictation({ composerKey, composer, context, engines = CLIENT_ENGINES, sources = AUDIO_SOURCES }: DictationInput): DictationState {
  const raw = usePluginConfig();
  const config = useMemo(() => parseDictationConfig(rememberedConfig(raw), engines[0]?.descriptor.id ?? ""), [raw, engines]);
  const choice = resolveChoice(config, readOverride(), engines, navigator.language);
  const { engine, language } = choice;
  const languageKey = choice.languages.join("+");

  useEffect(() => {
    if (choice.staleOverride) writeOverride({ ...readOverride(), engine: undefined });
  }, [choice.staleOverride]);

  const states = useEngineStates(choice.languages[0] ?? language);
  const [readyOffline, setReadyOffline] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `states` changes after an install or a reload of the page's files
  useEffect(() => {
    let live = true;
    void isReadyOffline(engine, languageKey ? languageKey.split("+") : [], settingsFor(config, engine)).then((ready) => live && setReadyOffline(ready));
    return () => {
      live = false;
    };
  }, [engine, languageKey, states, config]);

  const source = pickSource(sources);
  const from = source.ok ? source.source : undefined;
  useEffect(() => from?.warm?.(), [from]);
  const unavailable = whyUnavailable({ source, choice, states, readyOffline });
  const view = useSyncExternalStore(controller.subscribe, () => controller.view(composerKey));

  // Before the browser paints: no text may arrive between a switch of composers and the detach.
  useLayoutEffect(() => controller.attach(composerKey, composer), [composerKey, composer]);

  const plan = (from: AudioSource): DictationPlan => {
    const run = (which: ClientEngine, languages: readonly string[]): EngineRun => ({
      descriptor: which.descriptor,
      client: which.client,
      request: { languages, settings: settingsFor(config, which) },
      hints: which.descriptor.acceptsHints ? usableHints([...config.hints, ...(config.contextHints ? context : [])]) : [],
      prepare: () => prepareTicket(which.descriptor.id, languages),
      assets: createAssetCache(which.descriptor),
    });
    return {
      source: from,
      engine: run(engine, choice.languages),
      async fallback() {
        const other = engines.find((e) => e.descriptor.id === config.fallback);
        if (!other || other === engine) return null;
        const { label } = other.descriptor;
        const languages = engineLanguages(other.descriptor, language, config.moreLanguages);
        if (!languages[0]) return { problem: "language", label };
        if (await isReadyOffline(other, languages, settingsFor(config, other))) return { engine: run(other, languages) };
        const now = await fetchStates(languages[0], FALLBACK_CHECK_MS);
        const ready = now.kind === "ok" && engineProblem(now.engines[other.descriptor.id]) === null;
        return ready ? { engine: run(other, languages) } : { problem: "not-ready", label };
      },
    };
  };

  const recheck = useCallback(() => void refreshStates(choice.languages[0] ?? language), [choice.languages[0], language]);
  return {
    config,
    choice,
    unavailable,
    view,
    toggle() {
      if (view && ["starting", "recording"].includes(view.phase)) return controller.stop(composerKey);
      if (view?.phase === "finishing" || unavailable || !source.ok) return;
      controller.start(composerKey, plan(source.source));
    },
    cancel: () => controller.cancel(composerKey),
    recheck,
  };
}
