// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import { mdiAlert } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useState } from "react";
import { getApiBase } from "../../../lib/api/api-context.js";
import { useI18n } from "../../../lib/i18n/i18n.js";
import { CONTROL, Row } from "../kit/index.js";
import type { Config, NetworkInterfaceInfo } from "../settings-config.js";


/**
 * True when the request guard has at least one line of defense configured:
 * an OAuth provider, or a trusted network / bypass host. Drives the
 * all-interfaces exposure warning. See change: configurable-bind-host.
 */
export function hasGuardConfig(config: Config): boolean {
  const hasProviders = Object.keys(config.auth?.providers ?? {}).length > 0;
  const hasTrusted = (config.trustedNetworks ?? []).length > 0;
  const hasBypassHosts = (config.auth?.bypassHosts ?? []).length > 0;
  return hasProviders || hasTrusted || hasBypassHosts;
}

export type ListenMode = "local" | "all" | "specific";

export function bindHostToMode(host: string): ListenMode {
  if (host === "127.0.0.1") return "local";
  if (host === "0.0.0.0") return "all";
  return "specific";
}

/**
 * 3-way listen-interface picker bound to `bindHost`: Local only (127.0.0.1),
 * All interfaces (0.0.0.0), or a specific detected NIC. Options for the
 * specific mode come from GET /api/network-interfaces. Shows an advisory
 * exposure warning when All interfaces is selected without guard config.
 * See change: configurable-bind-host.
 */
export function ListenInterfaceField({
  bindHost,
  hasGuardConfig: guarded,
  onChange,
}: {
  bindHost: string;
  hasGuardConfig: boolean;
  onChange: (host: string) => void;
}) {
  const { t } = useI18n();
  const mode = bindHostToMode(bindHost);
  const [interfaces, setInterfaces] = useState<NetworkInterfaceInfo[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetch(`${getApiBase()}/api/network-interfaces`)
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && data?.success) setInterfaces(data.data as NetworkInterfaceInfo[]);
      })
      .catch(() => { /* ignore — picker still offers local/all */ });
    return () => { cancelled = true; };
  }, []);

  const selectMode = (next: ListenMode) => {
    if (next === "local") onChange("127.0.0.1");
    else if (next === "all") onChange("0.0.0.0");
    else onChange(interfaces[0]?.address ?? bindHost);
  };

  const modeOptions: { value: ListenMode; label: string }[] = [
    { value: "local", label: t("settings.listenLocalOnly", undefined, "Only this computer (127.0.0.1)") },
    { value: "all", label: t("settings.listenAllInterfaces", undefined, "Any device on my network (0.0.0.0)") },
    ...(interfaces.length > 0 || mode === "specific" ? [{ value: "specific" as const, label: t("settings.listenSpecificInterface", undefined, "One network interface…") }] : []),
  ];

  return (
    <div data-testid="listen-interface-field">
      <Row
        label={t("settings.whoCanConnect", undefined, "Who can connect")}
        testId="server-bind"
        keyName="bindHost"
        help={t("settings.hint.whoCanConnect", undefined, "Only this computer keeps the dashboard private to this computer. Other devices need Any device on my network, plus the protections in Security & access.")}
      >
        <select
          aria-label={t("settings.whoCanConnect", undefined, "Who can connect")}
          data-testid="listen-mode-select"
          className={`${CONTROL} w-64`}
          value={mode}
          onChange={(e) => selectMode(e.target.value as ListenMode)}
        >
          {modeOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        {mode === "specific" && (
          <select
            aria-label={t("settings.listenSpecificInterface", undefined, "Network interface")}
            data-testid="listen-interface-select"
            className={`${CONTROL} w-56`}
            value={bindHost}
            onChange={(e) => onChange(e.target.value)}
          >
            {interfaces.map((iface) => (
              <option key={iface.address} value={iface.address}>{iface.name} — {iface.address}</option>
            ))}
          </select>
        )}
      </Row>
      {mode === "all" && !guarded && (
        <div data-testid="listen-exposure-warning" className="mt-1 flex items-start gap-2 rounded px-2 py-1.5 text-xs text-[var(--severity-warning-fg)] bg-[var(--severity-warning-bg)]">
          <Icon path={mdiAlert} size={0.7} className="mt-0.5 shrink-0" />
          <span>{t("settings.listenExposureWarning", undefined, "All interfaces exposes the dashboard on your LAN. No authentication or trusted networks are configured — anyone who can reach this host can access it.")}</span>
        </div>
      )}
    </div>
  );
}
