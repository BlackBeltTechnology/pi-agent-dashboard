// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import { TextField } from "@blackbelt-technology/dashboard-plugin-runtime";
import { t as i18nT, useI18n } from "../../../lib/i18n/i18n.js";
import { NEEDS_ISSUER, PROVIDER_LABELS, type ProviderConfig } from "../settings-config.js";


export function ProviderSection({ providerKey, provider, onChange }: {
  providerKey: string;
  provider?: ProviderConfig;
  onChange: (p: ProviderConfig | null) => void;
}) {
  const { t } = useI18n();
  const enabled = !!provider;
  const label = PROVIDER_LABELS[providerKey] || providerKey;
  const needsIssuer = NEEDS_ISSUER.has(providerKey);

  return (
    <div className="border border-[var(--border-secondary)] rounded p-3 mb-2">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium text-[var(--text-primary)]">{label}</span>
        <button
          onClick={() => {
            if (enabled) {
              onChange(null);
            } else {
              onChange({ clientId: "", clientSecret: "", ...(needsIssuer ? { issuerUrl: "" } : {}) });
            }
          }}
          className={`text-xs px-2 py-0.5 rounded ${enabled ? "bg-red-600/20 text-red-400 hover:bg-red-600/30" : "bg-green-600/20 text-green-400 hover:bg-green-600/30"}`}
        >
          {enabled ? t("common.remove", undefined, "Remove") : t("common.enable", undefined, "Enable")}
        </button>
      </div>
      {enabled && (
        <div className="space-y-2">
          <TextField
            hint={null}
            label={i18nT("gateway.clientId", undefined, "Client ID")}
            value={provider!.clientId}
            onChange={(v) => onChange({ ...provider!, clientId: v })}
          />
          <TextField
            hint={null}
            label={i18nT("gateway.clientSecret", undefined, "Client Secret")}
            value={provider!.clientSecret}
            onChange={(v) => onChange({ ...provider!, clientSecret: v })}
            type="password"
          />
          {needsIssuer && (
            <TextField
              hint={null}
              label={i18nT("gateway.issuerUrl", undefined, "Issuer URL")}
              value={provider!.issuerUrl || ""}
              onChange={(v) => onChange({ ...provider!, issuerUrl: v })}
              placeholder="https://keycloak.example.com/realms/myrealm"
            />
          )}
        </div>
      )}
    </div>
  );
}

export type TestState =
  | { kind: "idle" }
  | { kind: "testing" }
  | { kind: "ok"; modelCount: number; sample: string[] }
  | { kind: "err"; status?: number; message: string };
