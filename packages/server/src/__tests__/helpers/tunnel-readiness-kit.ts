/**
 * Shared fixture of `tunnel-readiness.test.ts` and its `tunnel-readiness.budget.test.ts` sibling: a
 * `TunnelProvider` whose every predicate is injectable.
 *
 * See change: migrate-budget-assertions (B-srv-141; design D3).
 */
import type {
  ProviderEndpoints,
  ProviderStatus,
  TunnelEndpoint,
  TunnelKind,
  TunnelMode,
  TunnelProvider,
  TunnelProviderId,
} from "@blackbelt-technology/pi-dashboard-shared/tunnel-provider.js";

/** A provider whose every predicate is injectable. */
export function stub(opts: {
  id?: TunnelProviderId;
  kind?: TunnelKind;
  detectBinary?: () => boolean;
  isEnrolled?: () => boolean;
  status?: () => ProviderStatus;
  probeLive?: () => Promise<TunnelEndpoint[]>;
  invalidateBinaryCache?: () => void;
}): TunnelProvider {
  const p: any = {
    id: opts.id ?? "zrok",
    kind: opts.kind ?? "child",
    supportsMode: (_m: TunnelMode) => true,
    detectBinary: opts.detectBinary ?? (() => true),
    isEnrolled: opts.isEnrolled ?? (() => true),
    status: opts.status ?? (() => ({ active: false, endpoints: [] })),
    connect: async (): Promise<ProviderEndpoints> => ({ endpoints: [] }),
    disconnect: async () => {},
  };
  if (opts.probeLive) p.probeLive = opts.probeLive;
  if (opts.invalidateBinaryCache) p.invalidateBinaryCache = opts.invalidateBinaryCache;
  return p as TunnelProvider;
}
