/**
 * Add-ons result line: the providers a package operation added or removed, taken from the
 * `package_providers_changed` broadcast that covers the operation (matched by `operationId`),
 * with an "Open Providers" link. Nothing renders when the operation changed no provider.
 *
 * See change: package-registered-provider-loading (design D6; task 8.5).
 */
import { SettingsNotice } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { PackageProvidersResponse } from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { getApiBase } from "../../lib/api/api-context.js";
import { useI18n } from "../../lib/i18n/i18n.js";
import { BTN } from "../settings/kit/index.js";

interface Result {
  added: { id: string; name: string; models: number }[];
  removed: string[];
}

export function PackageOperationProviders() {
  const { t } = useI18n();
  const [, navigate] = useLocation();
  const [result, setResult] = useState<Result | null>(null);
  const ops = useRef(new Set<string>());

  useEffect(() => {
    let alive = true;
    const onEvent = (e: Event) => {
      const msg = (e as CustomEvent).detail;
      if (msg?.type === "package_operation_complete" && msg.success && typeof msg.operationId === "string") {
        ops.current.add(msg.operationId);
        return;
      }
      if (msg?.type !== "package_providers_changed") return;
      const covered = Array.isArray(msg.operationIds) && msg.operationIds.some((id: string) => ops.current.has(id));
      if (!covered) return;
      const added: string[] = msg.added ?? [];
      const removed: string[] = msg.removed ?? [];
      if (added.length === 0 && removed.length === 0) {
        setResult(null);
        return;
      }
      void fetch(`${getApiBase()}/api/package-providers`)
        .then((r) => (r.ok ? (r.json() as Promise<PackageProvidersResponse>) : null))
        .catch(() => null)
        .then((list) => {
          if (!alive) return;
          setResult({
            added: added.map((id) => {
              const p = list?.providers.find((x) => x.id === id);
              return { id, name: p?.displayName ?? id, models: p?.models.length ?? 0 };
            }),
            removed,
          });
        });
    };
    window.addEventListener("pi-package-event", onEvent);
    return () => {
      alive = false;
      window.removeEventListener("pi-package-event", onEvent);
    };
  }, []);

  if (!result) return null;
  const parts = [
    ...result.added.map((p) => t("packageProviders.opAdded", { name: p.name, n: p.models }, `${p.name} added ${p.models} models.`)),
    ...result.removed.map((id) => t("packageProviders.opRemoved", { name: id }, `${id} was removed.`)),
  ];
  return (
    <div className="mb-3" data-testid="package-op-providers">
      <SettingsNotice
        tone="success"
        actions={
          <button type="button" className={BTN} data-testid="open-providers" onClick={() => navigate("/settings/providers")}>
            {t("packageProviders.openProviders", undefined, "Open Providers")}
          </button>
        }
      >
        {parts.join(" ")}
      </SettingsNotice>
    </div>
  );
}
