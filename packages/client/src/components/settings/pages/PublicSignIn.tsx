/**
 * "Anyone with the link" card, sign-in half: "Reachable by link" (`tunnel.enabled`, the same value the card's
 * "Turn off" writes), the sign-in providers, "Who may sign in" (`auth.allowedUsers`) and "Public address for
 * sign-in" (`auth.redirectBaseUrl`). Moved out of the retired Remote access Advanced block.
 * See change: redesign-settings-ux-and-onboarding (task 13.3); settings-hotfix (task 9.10, spec remote-access-wizard).
 */
import { SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiPlus } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useState } from "react";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { PasskeyImpactNote } from "../../connectivity/PasskeyImpactNote.js";
import { BTN, CONTROL, ItemRow, OverflowMenu, Row } from "../kit/index.js";
import { Switch } from "../kit/Switch.js";
import { ProviderSection } from "./ProviderSection.js";
import { useConfigPage } from "./page-context.js";

const TEXT_BTN = "focus-ring inline-flex min-h-[32px] items-center gap-1 rounded px-1.5 text-[13px] font-semibold text-[var(--accent-primary)] hover:bg-[var(--bg-hover)]";
const PROVIDER_EXTRA: Record<string, string> = { keycloak: "Your own Keycloak server.", oidc: "Any provider that speaks OpenID Connect." };
const PROVIDER_ROWS: [string, string][] = [["github", "GitHub"], ["google", "Google"], ["keycloak", "Keycloak"], ["oidc", "Other OpenID Connect"]];
const kindOf = (v: string) => (v.startsWith("*@") ? "Whole domain" : v.includes("@") ? "Email" : "GitHub name");

/** Stacked list: a row per entry with ⋮ Remove, then "+ Add person". */
function PeopleEditor({ items, onChange }: { items: string[]; onChange: (v: string[]) => void }) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const commit = () => { const v = draft.trim(); if (v && !items.includes(v)) onChange([...items, v]); setDraft(""); setAdding(false); };
  return (
    <Row label="Who may sign in" keyName="auth.allowedUsers" stacked testId="allowed-users"
      help="A GitHub name, an email address, or a whole domain written as *@your-company.com. Only these people get past sign-in.">
      <ul className="flex flex-col">
        {items.length === 0 && <li className="text-[12px] text-[var(--text-secondary)]">{i18nT("settings.remoteAccessPage.nobodyYetAddYourselfFirst", undefined, "Nobody yet. Add yourself first.")}</li>}
        {items.map((u) => (
          <li key={u} className="flex min-h-[36px] items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--text-primary)]">{u}</span>
            <span className="text-[12px] text-[var(--text-secondary)]">{kindOf(u)}</span>
            <OverflowMenu label={u} actions={[{ label: "Remove", danger: true, onSelect: () => onChange(items.filter((x) => x !== u)) }]} />
          </li>
        ))}
      </ul>
      {adding ? (
        <div className="flex gap-2">
          <input autoFocus aria-label={i18nT("settings.remoteAccessPage.whoMaySignIn", undefined, "Who may sign in")} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && commit()} className={`${CONTROL} min-w-0 flex-1`} />
          <button type="button" className={BTN} onClick={commit}>Add</button>
        </div>
      ) : (
        <div><button type="button" data-testid="add-user" className={TEXT_BTN} onClick={() => setAdding(true)}><Icon path={mdiPlus} size={0.55} aria-hidden />Add person</button></div>
      )}
    </Row>
  );
}


export function PublicSignInRows() {
  const { config, openEnrolment, update } = useConfigPage();
  const users = config.auth?.allowedUsers ?? [];
  const setProvider = (key: string, p: Parameters<React.ComponentProps<typeof ProviderSection>["onChange"]>[0]) => update((c) => {
    if (!c.auth) c.auth = { secret: "", providers: {}, allowedUsers: [] };
    if (p) c.auth.providers[key] = p; else delete c.auth.providers[key];
  });
  return (
    <>
      <Row label="Reachable by link" keyName="tunnel.enabled" testId="tunnel" help="Turns the link on or off. Turning it off closes it at once."
        note={config.tunnel.enabled ? "On. The link appears once it connects." : "Off. No link exists."}>
        <span data-testid="tunnel-switch" className="inline-flex"><Switch label="Reachable by link" checked={config.tunnel.enabled} onChange={(v) => update((c) => { c.tunnel.enabled = v; })} /></span>
      </Row>
      {openEnrolment.length > 0 && (
        <div role="status" data-testid="open-enrolment-banner" className="rounded border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] px-3 py-2 text-[12px] text-[var(--severity-warning-fg)]">
          <p className="font-semibold">Sign-in is not restricted</p>
          <ul className="mt-1 list-disc pl-4">
            {openEnrolment.map((e) => (
              <li key={e.provider} data-testid={`open-enrolment-${e.provider}`}>
                {e.mode === "refused"
                  ? `Sign-in via ${e.provider} is refused: it is a public identity provider and nobody is listed under Who may sign in. Add people below to enable sign-in.`
                  : `${e.provider} is open to every issuer account: nobody is listed under Who may sign in. Add people below to restrict it.`}
              </li>
            ))}
          </ul>
        </div>
      )}
      {PROVIDER_ROWS.map(([key, name]) => {
        const on = !!config.auth?.providers?.[key];
        return (
          <div key={key}>
            <ItemRow title={name} testId={`signin-row-${name}`} meta={on ? "People can sign in with this account." : PROVIDER_EXTRA[key] ?? "Not set up."}
              status={on ? <SettingsStatusPill tone="success">On</SettingsStatusPill> : undefined}
              action={on ? undefined : <button type="button" data-testid={`signin-${name}`} className={BTN} onClick={() => setProvider(key, { clientId: "", clientSecret: "", ...(key === "keycloak" || key === "oidc" ? { issuerUrl: "" } : {}) })}>Set up</button>}
              menu={on ? [{ label: "Turn off", danger: true, onSelect: () => setProvider(key, null) }] : undefined} />
            {on && <div className="pb-2"><ProviderSection providerKey={key} provider={config.auth?.providers?.[key]} onChange={(p) => setProvider(key, p)} /></div>}
          </div>
        );
      })}
      <PeopleEditor items={users} onChange={(v) => update((c) => { if (!c.auth) c.auth = { secret: "", providers: {}, allowedUsers: [] }; c.auth.allowedUsers = v; })} />
      <Row label="Public address for sign-in" keyName="auth.redirectBaseUrl" testId="redirect-base" stacked
        help="The address people type in their browser. Register this same address with the sign-in provider.">
        <input type="url" inputMode="url" aria-label={i18nT("settings.remoteAccessPage.publicAddressForSignIn", undefined, "Public address for sign-in")} data-testid="redirect-base-url-input" className={`${CONTROL} font-mono`} placeholder="https://pi.example.com"
          value={config.auth?.redirectBaseUrl ?? ""}
          onChange={(e) => { const value = e.target.value; update((c) => { if (!c.auth) c.auth = { secret: "", providers: {} }; c.auth.redirectBaseUrl = value; }); }} />
        <PasskeyImpactNote query={{ redirectBaseUrl: config.auth?.redirectBaseUrl ?? "" }} testId="redirect-base-url-passkey-impact" debounceMs={400} />
      </Row>
    </>
  );
}
