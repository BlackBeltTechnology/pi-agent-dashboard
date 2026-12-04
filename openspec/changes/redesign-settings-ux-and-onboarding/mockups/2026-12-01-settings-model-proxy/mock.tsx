// Models › Model proxy: today's "API Proxy" section lifted out of Providers into its own page, in plain words.
// Current = REAL SettingsPanel "providers" (API Proxy is the lower half). Proposed = NextSettings + field kit.
// Audit: F7 (proxy has its own Default Model), F11 ("path-prefix-less base URLs", "API keys" next to provider keys), F9 (save contract).
//
// Feature map (every control in the old API Proxy section -> where it is now):
//   API Proxy switch (expose /v1/chat/completions + /v1/messages)  -> "Share models with other apps" switch + the two addresses with Copy
//   Default Model (optional, used when request omits model)       -> row "Default model: follows Default model" (read-only link); override under Advanced › "Use a different default"
//   Preferred Models (ordered fallback; supersedes Default)       -> "Preferred models" ItemRows, ⋮ = Move up / Move down / Remove, Add model
//   Model Aliases (short name -> fully-qualified model)           -> "Model aliases" ItemRows (⋮ Remove) + Add alias
//   Second Port (optional, clients that hardcode /v1-less URLs)   -> Advanced › "Extra port" ("Extra port for apps that can't use a /v1 path")
//   API KEYS list, refresh, "No API keys yet.", + New API key      -> "Access keys for apps" (renamed: not provider keys): ItemRow list (⋮ Revoke), Refresh, New app key
import { Advanced, BTN, BTN_PRIMARY, ItemRow, NextPhone, NextSettings, PageHeader, Row, Section, Switch, TextInput } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsCopyButton, SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 900;
const noop = () => {};

const MONO = "font-mono text-[12px] text-[var(--text-primary)]";

function Address({ label, url }: { label: string; url: string }) {
  return (
    <Row stacked label={label} testId={`proxy-addr-${url.endsWith("messages") ? "anthropic" : "openai"}`}>
      <div className="flex items-center gap-2">
        <code className={`${MONO} min-w-0 flex-1 truncate rounded bg-[var(--bg-primary)] px-2 py-1`}>{url}</code>
        <SettingsCopyButton text={url} label="Copy" />
      </div>
    </Row>
  );
}

export function ProxyBody({ on = true, aliasDraft = false, newKey = false }: { on?: boolean; aliasDraft?: boolean; newKey?: boolean }) {
  const [enabled, setEnabled] = useState(on);
  const [pref, setPref] = useState(["anthropic/claude-sonnet-5-5", "openrouter/deepseek/deepseek-v4"]);
  const [port, setPort] = useState("");
  const aliases: [string, string][] = [["sonnet", "anthropic/claude-sonnet-5-5"], ["gpt-4o", "openai/gpt-5.5"], ...(aliasDraft ? [["fast", "anthropic/claude-haiku-4-5"] as [string, string]] : [])];
  const move = (i: number, d: number) => setPref((p) => { const n = [...p]; const j = i + d; if (j < 0 || j >= n.length) return p; [n[i], n[j]] = [n[j], n[i]]; return n; });
  return (
    <>
      <PageHeader title="Model proxy" description="Let editors, scripts and other apps use your connected models through one local address." />
      <Section title="Sharing">
        <Row label="Share models with other apps" testId="proxy-enabled" keyName="modelProxy.enabled" help="Apps on this computer can call your connected providers, without holding the provider keys."
          status={on !== enabled || aliasDraft ? <SettingsStatusPill tone="info">Changed</SettingsStatusPill> : undefined}
          note={enabled ? undefined : "Off: apps cannot connect. Your settings below are kept."}>
          <Switch label="Share models with other apps" checked={enabled} onChange={setEnabled} />
        </Row>
        {enabled && <Address label="OpenAI-style address" url="http://localhost:8300/v1" />}
        {enabled && <Address label="Anthropic-style address" url="http://localhost:8300/v1/messages" />}
        <Row label="Default model" testId="proxy-default" help="Used for requests that name no model. It follows the Default model; override under Advanced."
          status={<SettingsStatusPill tone="neutral">Follows default model</SettingsStatusPill>}>
          <code className={MONO}>claude-sonnet-5-5</code>
          <button type="button" data-testid="next-default-link" className="focus-ring text-[13px] font-semibold text-[var(--accent-primary)] hover:underline">Open in Models</button>
        </Row>
      </Section>
      <div className={enabled ? "" : "opacity-60"} aria-disabled={!enabled}>
        <Section title="Preferred models" help="Tried in this order. The first one that is available answers.">
          {pref.map((m, i) => (
            <ItemRow key={m} testId={`proxy-pref-${i}`} title={<span><span className="mr-2 font-normal text-[var(--text-secondary)]">{i + 1}</span><code className={MONO}>{m}</code></span>}
              menu={[{ label: "Move up", onSelect: () => move(i, -1) }, { label: "Move down", onSelect: () => move(i, 1) }, { label: "Remove", danger: true, onSelect: () => setPref(pref.filter((x) => x !== m)) }]} />
          ))}
          <div><button type="button" className={BTN}>Add model</button></div>
        </Section>
        <Section title="Model aliases" help="A short name an app can ask for. It is swapped for the full model name.">
          {aliases.map(([a, t]) => (
            <ItemRow key={a} testId={`proxy-alias-${a}`} title={<code className={MONO}>{a}</code>} meta={<>to <code className="font-mono">{t}</code></>} menu={[{ label: "Remove", danger: true }]} />
          ))}
          <div><button type="button" className={BTN}>Add alias</button></div>
        </Section>
        <Section title="Access keys for apps" help="Apps present one of these to use the proxy. They are not your provider keys: those live in Providers.">
          {newKey && <SettingsNotice tone="success">New key for dana-vscode: <code className={MONO}>pxk_live_9f2c41d0e7a8</code>. Copy it now; it is shown once.</SettingsNotice>}
          {newKey || !on
            ? <ItemRow testId="proxy-key-dana" title="dana-vscode" meta="created just now" menu={[{ label: "Revoke", danger: true }]} />
            : <p className="text-[13px] text-[var(--text-secondary)]">No app keys yet.</p>}
          <div className="flex gap-2"><button type="button" className={BTN_PRIMARY}>New app key</button><button type="button" className={BTN}>Refresh</button></div>
        </Section>
        <Advanced count={2}>
          <Row label="Extra port" testId="proxy-second-port" keyName="modelProxy.secondPort" help="Extra port for apps that can't use a /v1 path."><TextInput label="Extra port" mono width="w-40" value={port} onChange={setPort} placeholder="e.g. 9876" /></Row>
          <Row label="Use a different default" testId="proxy-default-override" keyName="modelProxy.defaultModel" help="Leave empty to follow the Default model. Fill in only if the proxy should answer with another model."><TextInput label="Use a different default" mono width="w-56" value="" onChange={noop} placeholder="e.g. anthropic/claude-3-5-sonnet" /></Row>
        </Advanced>
      </div>
    </>
  );
}

const ph = (body: ReactNode, extra: object = {}) => <div style={{ height: H }}><NextSettings page="model-proxy" setup={null} children={body} {...extra} /></div>;

const mock: Mock = {
  title: "Model proxy - share models with apps",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="providers" />, fixtures, width: 1200, height: 900,
    script: [{ say: "API Proxy, below the providers", target: '[data-testid="settings-content"]', act: "spot" }],
    phone: { page: <SettingsPage page="providers" />, fixtures, script: [{ say: "API Proxy, below the providers", target: '[data-testid="settings-content"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Model proxy - desktop", width: 1200, fixtures,
      why: "API Proxy was the lower half of Providers, in jargon -> its own page, plain words, keys renamed (F7, F11).",
      current: <Issue n={1} tip="Proxy buried under Providers" block><div style={{ height: H }}><SettingsPage page="providers" /></div></Issue>,
      proposed: <Fix n={1} tip="Own page, plain words" block>{ph(<ProxyBody />)}</Fix>,
    },
    {
      title: "Model proxy - states", width: 1200, fixtures,
      why: "Default follows the Default model; edits join the Save bar; a new key is shown once; Off dims the rest.",
      steps: [
        { label: "alias added (dirty)", proposed: <Fix n={2} tip="Edits use the Save bar" block>{ph(<ProxyBody aliasDraft />, { dirty: ["model-proxy"], saveBar: { kind: "dirty", count: 1 } })}</Fix> },
        { label: "new key (acts at once)", proposed: <Fix n={3} tip="Key shown once, copy" block>{ph(<ProxyBody newKey />)}</Fix> },
        { label: "proxy off", proposed: ph(<ProxyBody on={false} />) },
      ],
    },
    {
      title: "Model proxy - phone", phone: true, fixtures,
      why: "Same sections stacked; address rows scroll, buttons keep 44 px targets.",
      current: <Issue n={4} tip="Proxy form inside Providers" block><div style={{ height: 760 }}><SettingsPage page="providers" /></div></Issue>,
      proposed: <Fix n={4} tip="Own drill-down page" block><div style={{ height: 760 }}><NextPhone page="model-proxy" pages={{ "model-proxy": <ProxyBody /> }} /></div></Fix>,
    },
  ],
};
export default mock;
