import { SettingsNotice } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiCheckCircle, mdiLoading } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useRef, useState } from "react";
import { PROVIDER_AUTH_EVENT } from "../../hooks/useProvidersReady.js";
import { refreshProviderModels } from "../../lib/api/providers-api.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { BTN, BTN_PRIMARY, CONTROL, OptionCard, Row } from "../settings/kit/index.js";
import { ProviderAuthSection } from "../settings/ProviderAuthSection.js";
import { probeProvider, saveTestedCredential } from "./setup-api.js";
import { OLLAMA_ADDRESS, SETUP_PROVIDERS, type SetupProviderCard } from "./setup-providers.js";
import { CARD, H2, LEAD, OK_TEXT } from "./setup-ui.js";
import type { SetupState } from "./useSetupState.js";

type Test = "idle" | "testing" | "ok" | "rejected" | "unreachable";
const POPULAR = new Set(SETUP_PROVIDERS.map((p) => p.catalogueId));

function Spinner() {
  return <Icon path={mdiLoading} size={0.7} aria-hidden className="animate-spin" />;
}

/**
 * Connect a model: six provider cards + "Other provider" (the Providers Add provider dialog). A key is
 * probed BEFORE anything is saved; only a tested provider (stored credential + loadable model list)
 * counts. See change: redesign-settings-ux-and-onboarding (task 17.2; delta spec settings-setup-flow).
 */
export function ProviderStep({ state }: { state: SetupState }) {
  const { connected, untested, reload } = state;
  const [pick, setPick] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const [test, setTest] = useState<Test>("idle");
  const [count, setCount] = useState(0);
  // The shared Add provider dialog: `null` picker, a provider id = its pane (OAuth sign-in).
  const [host, setHost] = useState<{ initial: string | null } | null>(null);
  const runId = useRef(0);

  const other = connected.find((c) => !POPULAR.has(c.id));
  const firstCard = (id: string) => SETUP_PROVIDERS.find((p) => p.catalogueId === id && p.kind !== "oauth") ?? SETUP_PROVIDERS.find((p) => p.catalogueId === id);
  const initialId = connected[0] ? firstCard(connected[0].id)?.id ?? "other" : untested[0] ? firstCard(untested[0].id)?.id ?? "anthropic" : "anthropic";
  const selected = pick ?? initialId;
  const card: SetupProviderCard | undefined = SETUP_PROVIDERS.find((p) => p.id === selected);

  const select = (id: string) => {
    runId.current++;
    setPick(id);
    setKey("");
    setTest("idle");
  };

  const run = async () => {
    if (!card) return;
    const id = ++runId.current;
    setTest("testing");
    const outcome = await probeProvider(card, key);
    if (id !== runId.current) return;
    if (!outcome.ok) return setTest(outcome.kind);
    // Tested: only now is the credential written.
    const saved = await saveTestedCredential(card, key);
    if (id !== runId.current) return;
    if (!saved) return setTest("unreachable");
    setCount(outcome.modelCount);
    setTest("ok");
    window.dispatchEvent(new CustomEvent(PROVIDER_AUTH_EVENT));
  };

  /** Re-test a stored credential: ask the server to reload its model list, then re-read. */
  const retestStored = async () => {
    if (!card) return;
    const id = ++runId.current;
    setTest("testing");
    await refreshProviderModels(card.catalogueId);
    await reload();
    if (id === runId.current) setTest("idle");
  };

  const live = card ? connected.find((c) => c.id === card.catalogueId) : undefined;
  const isStored = !!card && untested.some((u) => u.id === card.catalogueId);
  const showOk = !!card && (test === "ok" || (!!live && !key && test === "idle"));
  const shownCount = test === "ok" && count ? count : live?.count ?? count;

  return (
    <div data-testid="setup-provider">
      <h1 className={H2}>{i18nT("setup.providerStep.connectAModel", undefined, "Connect a model")}</h1>
      <p className={LEAD}>{i18nT("setup.providerStep.weTestItBeforeSaving", undefined, "We test it before saving, so a typo never counts as done.")}</p>
      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label={i18nT("setup.providerStep.modelProvider", undefined, "Model provider")}>
        {SETUP_PROVIDERS.map((x) => (
          <OptionCard key={x.id} testId={`provider-${x.id}`} selected={selected === x.id} onSelect={() => select(x.id)} title={x.name} summary={x.sub} />
        ))}
        <div className="sm:col-span-2">
          <OptionCard
            testId="provider-other"
            selected={selected === "other"}
            onSelect={() => { select("other"); setHost({ initial: null }); }}
            title={other ? other.name : "Other provider"}
            summary={other ? "Connected through Add provider" : "Groq, Mistral, Bedrock, LM Studio, your own endpoint and more"}
          />
        </div>
      </div>
      {host && (
        <ProviderAuthSection
          addOnly={{ initial: host.initial, onClose: () => { setHost(null); void reload(); } }}
          onCredentialsChanged={() => void reload()}
        />
      )}
      {selected === "other" ? (
        <div className={`${CARD} mt-4 flex items-center gap-3`}>
          {other ? (
            <>
              <span data-testid="setup-test-ok" role="status" className={`${OK_TEXT} flex-1`}>
                <Icon path={mdiCheckCircle} size={0.7} aria-hidden />{other.name} connected · {other.count} models available
              </span>
              <button type="button" className={BTN} data-testid="setup-change-other" onClick={() => setHost({ initial: null })}>Change</button>
            </>
          ) : (
            <span className="text-[13px] text-[var(--text-secondary)]">{i18nT("setup.providerStep.pickAProviderInThe", undefined, "Pick a provider in the dialog to connect it.")}</span>
          )}
        </div>
      ) : card ? (
        <div className={`${CARD} mt-4`}>
          {card.kind === "key" && (
            <Row stacked label={card.label} help="Kept on this computer only. Find it in your provider's console under API keys.">
              <input
                data-testid="setup-key"
                aria-label={card.label}
                type="password"
                autoComplete="off"
                value={key}
                placeholder={card.placeholder}
                onChange={(e) => { runId.current++; setKey(e.target.value); setTest("idle"); }}
                className={`${CONTROL} w-full font-mono`}
              />
            </Row>
          )}
          {card.kind === "oauth" && <Row label="Sign in with your Claude account" help="A browser tab opens for the sign-in. pi never sees your password." />}
          {card.kind === "local" && (
            <Row stacked label={card.label} help="Ollama is running on this computer. No key is needed.">
              <input aria-label={card.label} readOnly value={OLLAMA_ADDRESS} className={`${CONTROL} w-full font-mono`} />
            </Row>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {card.kind === "oauth" ? (
              <button type="button" data-testid="setup-test" className={BTN_PRIMARY} onClick={() => setHost({ initial: "anthropic" })}>Sign in and test</button>
            ) : (
              <button
                type="button"
                data-testid="setup-test"
                disabled={test === "testing" || (card.kind === "key" && !key)}
                onClick={() => void run()}
                className={`${BTN_PRIMARY} disabled:opacity-50`}
              >
                {test === "testing" ? <><Spinner />Testing…</> : "Test & save"}
              </button>
            )}
            {test === "idle" && !showOk && !isStored && (card.kind !== "key" || key) && <span data-testid="setup-not-tested" className="text-[12px] text-[var(--text-secondary)]">{i18nT("setup.providerStep.notTested", undefined, "Not tested")}</span>}
            {isStored && !live && !key && test !== "testing" && (
              <>
                <span data-testid="setup-not-tested" className="text-[12px] text-[var(--text-secondary)]">{i18nT("setup.providerStep.notTested", undefined, "Not tested")}</span>
                <button type="button" className={BTN} data-testid="setup-retest" onClick={() => void retestStored()}>Test</button>
              </>
            )}
            {showOk && (
              <span data-testid="setup-test-ok" role="status" className={OK_TEXT}>
                <Icon path={mdiCheckCircle} size={0.7} aria-hidden />Connected · {shownCount} models available
              </span>
            )}
          </div>
          {test === "unreachable" && (
            <div className="mt-3">
              <SettingsNotice tone="error" testId="setup-test-unreachable" role="alert" onRetry={() => void run()} retryLabel="Retry">
                Couldn't reach {card.short}.
              </SettingsNotice>
            </div>
          )}
          {test === "rejected" && (
            <div className="mt-3">
              <SettingsNotice tone="error" testId="setup-test-error" role="alert">This key was rejected (401). Check it and try again.</SettingsNotice>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
