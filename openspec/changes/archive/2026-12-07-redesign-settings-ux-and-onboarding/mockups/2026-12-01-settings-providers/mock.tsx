// Models › Providers: connected list with health, "Add provider" with Test & save, Remove confirm.
// Current = REAL SettingsPanel "providers" over captured fixtures (R2). Proposed = NextSettings + the real
// ProviderHealthPill (@app) for the status pill; the add dialog is the SHARED `@locate/add-provider.tsx` (also used by setup).
// Audit: F2 (fake key counts as connected), F11 (catalogue jargon), F17 (picker ↓ / "(API Key)" search / Advanced open), P5 (remove confirms, #1216).
//
// Feature map (every control on today's Providers page -> where it is now):
//   Provider Authentication header + "Add provider  50 available"  -> page action "Add provider" (count in the picker)
//   "Showing built-in providers only … catalogue" notice           -> plain notice "More providers appear after your first session starts."
//   Connected row (name, type badge, masked key, Edit, Remove)     -> ItemRow: name, ONE meta line "API key · sk-ant…x7Q", ProviderHealthPill, primary Edit, ⋮ (Remove -> confirm dialog, Copy details)
//   Add dialog: picker, key field, env fields, advanced            -> Add provider dialog: picker (search incl. "(API Key)", arrows) -> key -> Test & save; Advanced collapsed (Base URL, Extra headers)
//   Per-provider scope editor / custom-endpoint health             -> Edit dialog keeps scope + endpoint; health pill is the same real ProviderHealthPill
//   API Proxy section (toggle, default, preferred, aliases, 2nd port, keys) -> MOVED to Models › Model proxy (compact text link at the bottom)
import { BTN, BTN_PRIMARY, HelpTip, ItemRow, NextPhone, NextSettings, PageHeader, Section } from "@locate/settings-next.tsx";
import { AddProviderDialog } from "@locate/add-provider.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { type PillView, ProviderHealthPill } from "@app/components/settings/ProviderHealthPill.tsx";
import { SettingsNotice } from "@rt/settings-fields.tsx";
import { mdiKey } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 800;
const noop = () => {};

// -- Proposed page ------------------------------------------------------------------------------
interface Prov { id: string; name: string; sub: string; view: PillView }
const ROWS: Prov[] = [
  { id: "anthropic", name: "Anthropic", sub: "API key · sk-ant…x7Q", view: { kind: "ok", modelCount: 14 } },
  { id: "openrouter", name: "OpenRouter", sub: "Account sign-in · dana@pi-dashboard.dev", view: { kind: "ok", modelCount: 31 } },
  { id: "vllm", name: "local-vllm", sub: "Custom endpoint · http://gpu-box.lan:8000/v1", view: { kind: "unreachable", error: "ECONNREFUSED gpu-box.lan:8000" } },
];

function ProviderRow({ r, confirming }: { r: Prov; confirming?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <ItemRow
        icon={mdiKey} title={r.name} meta={r.sub} testId={`provider-${r.id}`}
        status={<ProviderHealthPill view={r.view.kind === "unreachable" ? { kind: "unreachable", error: "" } : r.view} />}
        action={confirming ? undefined : <button type="button" className={BTN}>Edit</button>}
        menu={confirming ? undefined : [{ label: "Copy details" }, { label: "Remove", danger: true }]}
      />
      {r.view.kind === "unreachable" && <p data-testid={`err-${r.id}`} className="pl-[30px] text-[12px] text-[var(--severity-error-fg)]">Can't reach gpu-box.lan:8000. Is the server running? Edit the URL or test again.</p>}
    </div>
  );
}

export function ProvidersBody({ confirm = false }: { confirm?: boolean }) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHeader title="Providers" description={<>Connect the AI services pi can use.<HelpTip label="Provider keys">A key is tested before it is saved.</HelpTip></>}
        actions={<button type="button" className={BTN_PRIMARY} data-testid="next-add-provider" onClick={() => setAdding(true)}>Add provider</button>} />
      <Section title="Connected" help="Models from these providers appear in the model picker.">
        {ROWS.map((r) => <ProviderRow key={r.id} r={r} confirming={confirm && r.id === "vllm"} />)}
      </Section>
      <SettingsNotice tone="info">More providers appear after your first session starts.</SettingsNotice>
      <p className="mt-4 text-[13px] text-[var(--text-secondary)]">
        Share these models with other apps in{" "}
        <button type="button" data-testid="next-proxy-link" className="focus-ring font-semibold text-[var(--accent-primary)] hover:underline">Models, Model proxy</button>.
      </p>
      {adding && <AddProviderDialog modal onClose={() => setAdding(false)} />}
    </>
  );
}

// -- Add provider dialog (drawn as a card) -------------------------------------------------------
function Card({ title, children, footer }: { title: string; children: ReactNode; footer: ReactNode }) {
  return (
    <div className="flex items-center justify-center bg-[var(--bg-tertiary)] p-6" style={{ minHeight: 520 }}>
      <div role="dialog" aria-label={title} style={{ maxWidth: 440 }} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] shadow-lg">
        <h2 className="border-b border-[var(--border-secondary)] px-4 py-3 text-base font-semibold text-[var(--text-primary)]">{title}</h2>
        <div className="flex flex-col gap-3 px-4 py-3">{children}</div>
        <div className="flex justify-end gap-2 border-t border-[var(--border-secondary)] px-4 py-3">{footer}</div>
      </div>
    </div>
  );
}

function RemoveConfirm() {
  return (
    <Card title="Remove local-vllm?" footer={<><button type="button" className={BTN}>Keep it</button><button type="button" className={BTN_PRIMARY} data-testid="next-confirm-remove">Remove provider</button></>}>
      <p className="text-[13px] text-[var(--text-primary)]">Its 3 models disappear from the model picker. Sessions using them keep running until they end.</p>
      <p className="text-[12px] text-[var(--text-secondary)]">Your key stays in the vault until you delete it there.</p>
    </Card>
  );
}

const ph = (body: ReactNode) => <div style={{ height: H }}><NextSettings page="providers" setup={null} children={body} /></div>;

const mock: Mock = {
  title: "Providers - connect, test, remove",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="providers" />, fixtures, width: 1200, height: H,
    script: [{ say: "Providers page", target: '[data-testid="settings-content"]', act: "spot" }],
    phone: { page: <SettingsPage page="providers" />, fixtures, script: [{ say: "Providers page", target: '[data-testid="settings-content"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Providers - desktop", width: 1200, fixtures,
      why: "Catalogue jargon, API Proxy mixed in, no health on keys -> plain list with health, proxy link out (F2, F11).",
      current: (
        <Issue n={1} tip="Jargon + proxy mixed in" block>
          <div style={{ height: H }}><SettingsPage page="providers" /></div>
        </Issue>
      ),
      proposed: (
        <Fix n={1} tip="Plain copy, health, proxy link" block>{ph(<ProvidersBody />)}</Fix>
      ),
    },
    {
      title: "Providers - add with Test & save", width: 1200, fixtures,
      why: "Key goes through Test & save: testing, Connected 14 models, or a 401 inline. Picker search + arrows (F2, F17).",
      steps: [
        { label: "pick (search 'anthropic api', arrow keys)", proposed: <Fix n={2} tip="'(API Key)' matches, arrows work" block><AddProviderDialog query="anthropic api" /></Fix> },
        { label: "key, Advanced collapsed", proposed: <Fix n={3} tip="Advanced collapsed" block><AddProviderDialog picked="Anthropic (API Key)" stage="idle" /></Fix> },
        { label: "testing", proposed: <AddProviderDialog picked="Anthropic (API Key)" stage="testing" /> },
        { label: "connected", proposed: <Fix n={4} tip="Verified before saved" block><AddProviderDialog picked="Anthropic (API Key)" stage="ok" /></Fix> },
        { label: "key rejected", proposed: <Fix n={5} tip="401 inline, copy details" block><AddProviderDialog picked="Anthropic (API Key)" stage="fail" /></Fix> },
      ],
    },
    {
      title: "Providers - remove confirms", width: 1200, fixtures,
      why: "Remove acts at once today, with no confirm (issue #1216) -> one dialog says what disappears.",
      steps: [
        { label: "Remove clicked", proposed: <Fix n={6} tip="Confirm before removing" block><RemoveConfirm /></Fix> },
        { label: "removed", proposed: ph(<><PageHeader title="Providers" description={<>Connect the AI services pi can use.<HelpTip label="Provider keys">A key is tested before it is saved.</HelpTip></>} /><Section title="Connected">{ROWS.slice(0, 2).map((r) => <ProviderRow key={r.id} r={r} />)}</Section></>) },
      ],
    },
    {
      title: "Providers - phone", phone: true, fixtures,
      why: "Same list as a drill-down page; Add provider stays one tap away.",
      current: <Issue n={7} tip="Long page, proxy form inline" block><div style={{ height: 760 }}><SettingsPage page="providers" /></div></Issue>,
      proposed: <Fix n={7} tip="List, health, proxy link" block><div style={{ height: 760 }}><NextPhone page="providers" pages={{ providers: <ProvidersBody /> }} /></div></Fix>,
    },
  ],
};
export default mock;
