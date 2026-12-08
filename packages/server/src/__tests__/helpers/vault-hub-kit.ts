/**
 * Shared fixtures of `vault-delivery-projects.test.ts` and its `vault-delivery-projects.budget.test.ts` sibling: the
 * `createVaultDeliveryHub` factory and the `vault_sync_request` builder. Each file owns its module state
 * (`dir`, `store`, `sent`, `enabled`, `tls`, `origins`, `disconnected`: reassigned in its own `beforeEach`);
 * `makeMkHub` reads it lazily through `env()`.
 *
 * See change: migrate-budget-assertions (B-srv-143; design D3, D6 exception).
 */
import type { VaultSnapshotMessage, VaultSyncRequestMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { UNATTRIBUTED_REMOTE } from "../../session/session-origin.js";
import { createVaultDeliveryHub, type VaultDeliveryHubDeps } from "../../vault/vault-delivery-hub.js";
import type { VaultStore } from "../../vault/vault-store.js";

export interface HubEnv {
  store: VaultStore;
  sent: Array<{ sessionId: string; msg: VaultSnapshotMessage }>;
  enabled: boolean;
  tls: boolean;
  origins: Record<string, { local: boolean; deviceId?: string }>;
  disconnected: Set<string>;
}

export const makeMkHub = (env: () => HubEnv) => (extra: Partial<VaultDeliveryHubDeps> = {}) => {
  const e = env();
  return createVaultDeliveryHub({
    store: e.store,
    getOrigin: (id) => env().origins[id],
    send: (sessionId, msg) => { env().sent.push({ sessionId, msg: msg as VaultSnapshotMessage }); return true; },
    isDeliveryEnabled: () => env().enabled,
    getGraceHours: () => 24,
    // `tls` stands for "this remote device's bridge is on a proven TLS channel" (prove-vault-bridge-tls).
    getChannel: (id) => {
      const x = env();
      return x.origins[id]?.local
        ? { admission: "unix", provenTls: false, ticketTls: false }
        : x.origins[id]?.deviceId && x.origins[id]?.deviceId !== UNATTRIBUTED_REMOTE
          ? { admission: "device-ticket", provenTls: x.tls, ticketTls: x.tls, ticketDeviceId: x.origins[id]?.deviceId }
          : { admission: "local-ticket", provenTls: x.tls, ticketTls: x.tls };
    },
    getDeviceTrust: () => "eligible",
    isTlsBridgesLive: () => true,
    isSessionConnected: (id) => !env().disconnected.has(id),
    pushDelayMs: 10,
    ...extra,
  });
};

export const req = (sessionId: string, over: Partial<VaultSyncRequestMessage> = {}): VaultSyncRequestMessage => ({
  type: "vault_sync_request", sessionId, cwd: "/work/p", tracked: [], reason: "connect", certValidation: "enforced", ...over,
});
