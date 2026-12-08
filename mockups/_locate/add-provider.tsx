// Shared PROPOSED "Add provider" dialog (helper module, NOT a mock). ONE component for both
// Settings › Models › Providers ("Add provider") and the setup flow's "Connect a model" (Other provider…),
// so connecting a provider looks and behaves the same everywhere: pick (search, arrows, Enter) ->
// credentials for that kind (key / sign-in / local address / custom endpoint) -> Test & save -> Done.
// Static stills pass `query` / `picked` / `stage`; `modal` draws it over its nearest positioned ancestor.
// See change: redesign-settings-ux-and-onboarding (ui-plan.md §6, audit F2, F17).
import { ProviderHealthPill } from "@app/components/settings/ProviderHealthPill.tsx";
import { SettingsActionError, SettingsNotice } from "@rt/settings-fields.tsx";
import { mdiLoading, mdiMagnify } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useState } from "react";
import { Advanced, BTN, BTN_PRIMARY, CONTROL, Row, TextInput } from "./settings-next.tsx";

export type ProviderKind = "key" | "oauth" | "local" | "endpoint";
export interface CatalogEntry { name: string; models: number; kind: ProviderKind; ph?: string; where?: string }

/** Shortened catalogue (the real one lists ~50). Names keep "(API Key)" so search finds them (F17). */
export const PROVIDER_CATALOGUE: CatalogEntry[] = [
  { name: "Anthropic (API Key)", models: 14, kind: "key", ph: "sk-ant-…", where: "console.anthropic.com" },
  { name: "Anthropic (Claude Pro/Max)", models: 5, kind: "oauth" },
  { name: "OpenAI (API Key)", models: 22, kind: "key", ph: "sk-…", where: "platform.openai.com" },
  { name: "OpenAI (ChatGPT Plus/Pro)", models: 8, kind: "oauth" },
  { name: "Google Gemini (API Key)", models: 9, kind: "key", ph: "AI…", where: "aistudio.google.com" },
  { name: "OpenRouter", models: 180, kind: "key", ph: "sk-or-…", where: "openrouter.ai/keys" },
  { name: "Groq (API Key)", models: 12, kind: "key", ph: "gsk_…", where: "console.groq.com" },
  { name: "Mistral (API Key)", models: 11, kind: "key", ph: "…", where: "console.mistral.ai" },
  { name: "DeepSeek (API Key)", models: 3, kind: "key", ph: "sk-…", where: "platform.deepseek.com" },
  { name: "xAI Grok (API Key)", models: 6, kind: "key", ph: "xai-…", where: "console.x.ai" },
  { name: "Cerebras (API Key)", models: 4, kind: "key", ph: "csk-…", where: "cloud.cerebras.ai" },
  { name: "GitHub Copilot", models: 15, kind: "oauth" },
  { name: "Amazon Bedrock", models: 30, kind: "key", ph: "AKIA…", where: "the AWS console (IAM)" },
  { name: "Azure OpenAI", models: 10, kind: "endpoint" },
  { name: "Ollama (local)", models: 6, kind: "local" },
  { name: "LM Studio (local)", models: 4, kind: "local" },
  { name: "Custom endpoint", models: 3, kind: "endpoint" },
];
export const CATALOGUE_TOTAL = 50;

/** F17: every word of the query must appear anywhere in the name, parentheses included. */
const matches = (name: string, q: string) => q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => name.toLowerCase().includes(w));
/** Mock rule: a key with "0000" (or empty) is rejected with 401; anything else connects. */
const accepted = (e: CatalogEntry, key: string) => e.kind !== "key" || (key.length > 0 && !key.includes("0000"));

export type AddStage = "idle" | "testing" | "ok" | "fail";
export interface AddProviderProps {
  query?: string; active?: number; picked?: string; stage?: AddStage;
  /** Draw over the nearest positioned ancestor with a backdrop (else a centred still on a tinted canvas). */
  modal?: boolean; onClose?: () => void; onSaved?: (e: CatalogEntry) => void;
}

export function AddProviderDialog({ query = "", active = 0, picked, stage: initialStage = "idle", modal, onClose, onSaved }: AddProviderProps) {
  const [entry, setEntry] = useState<CatalogEntry>(PROVIDER_CATALOGUE.find((e) => e.name === picked) ?? PROVIDER_CATALOGUE[0]);
  const [step, setStep] = useState<"pick" | "creds">(picked ? "creds" : "pick");
  const [q, setQ] = useState(query);
  const [act, setAct] = useState(active);
  const [stage, setStage] = useState<AddStage>(initialStage);
  const [key, setKey] = useState(initialStage === "fail" ? "sk-ant-api03-0000…" : initialStage === "idle" ? "" : "sk-ant-api03-live…x7Q");
  const list = PROVIDER_CATALOGUE.filter((e) => matches(e.name, q));
  const cur = Math.min(act, Math.max(list.length - 1, 0));
  const pick = (e: CatalogEntry | undefined) => { if (!e) return; setEntry(e); setStep("creds"); setStage("idle"); setKey(""); };
  const test = () => { setStage("testing"); setTimeout(() => setStage(accepted(entry, key) ? "ok" : "fail"), 900); };
  const busy = stage === "testing";
  const title = step === "pick" ? "Add provider" : `Add ${entry.name}`;

  const footer = step === "pick"
    ? <><button type="button" className={BTN} onClick={onClose}>Cancel</button><button type="button" className={BTN_PRIMARY} data-testid="add-prov-continue" disabled={!list.length} onClick={() => pick(list[cur])}>Continue</button></>
    : stage === "ok"
      ? <button type="button" className={BTN_PRIMARY} data-testid="add-prov-done" onClick={() => { onSaved?.(entry); onClose?.(); }}>Done</button>
      : <><button type="button" className={BTN} onClick={() => setStep("pick")}>Back</button>
        <button type="button" className={BTN_PRIMARY} disabled={busy || (entry.kind === "key" && key === "")} onClick={test} data-testid="next-test-save">
          {busy && <Icon path={mdiLoading} size={0.6} className="animate-spin motion-reduce:animate-none" aria-hidden />}
          {busy ? "Testing…" : entry.kind === "oauth" ? "Sign in and test" : "Test & save"}
        </button></>;

  const body = step === "pick" ? (
    <>
      <label className="flex items-center gap-2 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-primary)] px-2.5 min-h-[36px]">
        <Icon path={mdiMagnify} size={0.65} aria-hidden className="text-[var(--text-secondary)]" />
        <input autoFocus aria-label="Search providers" placeholder={`Search ${CATALOGUE_TOTAL} providers`} value={q} data-testid="add-prov-search"
          onChange={(e) => { setQ(e.target.value); setAct(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setAct(Math.min(cur + 1, list.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setAct(Math.max(cur - 1, 0)); }
            if (e.key === "Enter") { e.preventDefault(); pick(list[cur]); }
          }}
          className="flex-1 bg-transparent text-[13px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)]" />
      </label>
      <ul role="listbox" aria-label="Providers" className="max-h-[240px] overflow-y-auto rounded-md border border-[var(--border-secondary)]">
        {list.map((e, i) => (
          <li key={e.name} role="option" aria-selected={i === cur}>
            <button type="button" data-testid={`add-prov-${e.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "")}`} onMouseEnter={() => setAct(i)} onClick={() => pick(e)}
              className={`w-full min-h-[36px] flex items-center gap-2 px-3 text-left text-[13px] ${i === cur ? "bg-[var(--bg-tertiary)] font-semibold text-[var(--text-primary)]" : "text-[var(--text-secondary)]"}`}>
              <span className="flex-1">{e.name}</span>
              <span className="text-[11px] font-normal text-[var(--text-secondary)]">{e.kind === "oauth" ? "sign-in" : e.kind === "local" ? "this computer" : e.kind === "endpoint" ? "URL" : "API key"}</span>
            </button>
          </li>
        ))}
        {list.length === 0 && <li className="px-3 py-2 text-[13px] text-[var(--text-secondary)]">No provider matches "{q}". Try "Custom endpoint".</li>}
      </ul>
    </>
  ) : (
    <>
      <div>
        {entry.kind === "key" && (
          <Row stacked label="API key" help={`From ${entry.where}. Tested before it is saved, then kept in your vault on this computer.`} testId="provider-api-key">
            <input aria-label="API key" type="password" autoComplete="off" value={key} onChange={(e) => { setKey(e.target.value); setStage("idle"); }} placeholder={entry.ph} disabled={busy || stage === "ok"} data-testid="add-prov-key" className={`${CONTROL} w-full font-mono`} />
          </Row>
        )}
        {entry.kind === "oauth" && <Row label={`Sign in with your ${entry.name.replace(/ \(.*/, "")} account`} help="A browser tab opens for the sign-in. pi never sees your password." />}
        {entry.kind === "local" && (
          <Row stacked label="Address" help="Found running on this computer. No key is needed.">
            <TextInput label="Address" mono value={entry.name.startsWith("LM") ? "http://localhost:1234/v1" : "http://localhost:11434"} />
          </Row>
        )}
        {entry.kind === "endpoint" && (
          <>
            <Row stacked label="Base URL" help="The OpenAI-compatible address of your server or gateway."><TextInput label="Base URL" mono value="" placeholder="https://gpu-box.lan:8000/v1" /></Row>
            <Row stacked label="API key" help="Leave empty if the server needs none."><TextInput label="API key" mono value="" placeholder="optional" /></Row>
          </>
        )}
        {stage === "fail" && <SettingsActionError id="key-err" details="HTTP 401 invalid x-api-key">Key rejected (401). Check the key and try again.</SettingsActionError>}
        {stage === "ok" && <div className="mt-2" data-testid="add-prov-ok"><ProviderHealthPill view={{ kind: "ok", modelCount: entry.models }} /></div>}
        {busy && <div className="mt-2"><ProviderHealthPill view={{ kind: "testing" }} /></div>}
      </div>
      {stage === "ok" && <SettingsNotice tone="success">Saved. Its models are ready in the model picker.</SettingsNotice>}
      {stage !== "ok" && entry.kind === "key" && (
        <Advanced count={2}>
          <Row stacked label="Base URL" help="Only for a proxy or a gateway in front of the provider." keyName="baseUrl"><TextInput label="Base URL" mono value="" placeholder="default" /></Row>
          <Row stacked label="Extra headers" help="One Name: value per line."><TextInput label="Extra headers" mono value="" placeholder="Name: value" /></Row>
        </Advanced>
      )}
    </>
  );

  const dialog = (
    <div role="dialog" aria-modal={modal || undefined} aria-label={title} data-testid="add-provider-dialog" style={{ maxWidth: 460 }}
      className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] shadow-lg">
      <h2 className="border-b border-[var(--border-secondary)] px-4 py-3 text-base font-semibold text-[var(--text-primary)]">{title}</h2>
      <div className="flex flex-col gap-3 px-4 py-3">{body}</div>
      <div className="flex justify-end gap-2 border-t border-[var(--border-secondary)] px-4 py-3">{footer}</div>
    </div>
  );
  return modal
    ? <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 p-4" onKeyDown={(e) => { if (e.key === "Escape") onClose?.(); }}>{dialog}</div>
    : <div className="flex items-center justify-center bg-[var(--bg-tertiary)] p-6" style={{ minHeight: 520 }}>{dialog}</div>;
}
