import { useCallback, useEffect, useState } from "react";
import { getApiBase } from "../lib/api/api-context.js";

export interface ProvidersReadyState {
  /** True when loading has finished at least once. */
  loading: boolean;
  /** True when at least one provider has a non-empty apiKey. */
  ready: boolean;
  /** Number of providers with a non-empty apiKey. */
  count: number;
  /**
   * Whether the `anthropic` subscription is authenticated: `true`/`false` from
   * a successful status read, `null` when that read failed (unknown). Additive.
   * See change: streamline-first-run (design D3).
   */
  anthropicAuthenticated: boolean | null;
}

/**
 * Window event dispatched on `window` after a successful credential write
 * (API-key save/removal, OAuth sign-in/sign-out, device-code completion,
 * custom-LLM-provider save). This hook refetches both readiness endpoints on
 * it. Import this constant at every dispatch site — do not retype the string.
 */
export const PROVIDER_AUTH_EVENT = "provider-auth-event";

/**
 * Observes `/api/providers` to determine whether at least one LLM provider has
 * a non-empty apiKey configured. Refetches on window focus and on the
 * `provider-auth-event` custom event (dispatched after OAuth / key entry).
 */
export function useProvidersReady(): ProvidersReadyState {
  const [state, setState] = useState<ProvidersReadyState>({
    loading: true,
    ready: false,
    count: 0,
    anthropicAuthenticated: null,
  });

  const refetch = useCallback(() => {
    const base = getApiBase();
    // Providers come from TWO sources:
    //   1. `/api/providers` — OpenAI-style baseUrl+apiKey entries in dashboard config
    //   2. `/api/provider-auth/status` — pi OAuth / API-key credentials (~/.pi/agent/auth.json)
    // A user is "ready" if ANY source has at least one authenticated/keyed entry.
    const providersP = fetch(`${base}/api/providers`)
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);
    const authStatusP = fetch(`${base}/api/provider-auth/status`)
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);

    // 3. `/api/package-providers` — package providers that are set up (`setUp`, not merely a stored credential).
    // See change: package-registered-provider-loading (task 8.16); package-provider-setup (D4).
    const packageP = fetch(`${base}/api/package-providers`)
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);

    Promise.all([providersP, authStatusP, packageP])
      .then(([providersData, authStatusData, packageData]) => {
        let count = 0;
        if (providersData?.success && providersData.providers) {
          const entries = Object.values(
            providersData.providers as Record<string, { apiKey?: string }>,
          );
          count += entries.filter(
            (p) => typeof p.apiKey === "string" && p.apiKey.trim().length > 0,
          ).length;
        }
        if (Array.isArray(authStatusData)) {
          count += (authStatusData as Array<{ authenticated?: boolean }>).filter(
            (s) => s?.authenticated === true,
          ).length;
        }
        if (Array.isArray(packageData?.providers)) {
          count += (packageData.providers as Array<{ setUp?: boolean }>).filter(
            (p) => p?.setUp === true,
          ).length;
        }
        const anthropicAuthenticated = Array.isArray(authStatusData)
          ? (authStatusData as Array<{ id?: string; authenticated?: boolean }>).some(
              (s) => s?.id === "anthropic" && s.authenticated === true,
            )
          : null;
        setState({ loading: false, ready: count > 0, count, anthropicAuthenticated });
      })
      .catch(() => {
        setState({ loading: false, ready: false, count: 0, anthropicAuthenticated: null });
      });
  }, []);

  useEffect(() => {
    refetch();
    const onFocus = () => refetch();
    const onAuthEvent = () => refetch();
    window.addEventListener("focus", onFocus);
    window.addEventListener(PROVIDER_AUTH_EVENT, onAuthEvent as EventListener);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(PROVIDER_AUTH_EVENT, onAuthEvent as EventListener);
    };
  }, [refetch]);

  return state;
}
