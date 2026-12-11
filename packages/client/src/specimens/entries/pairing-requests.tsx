/**
 * Specimen renderer: Devices ▸ "A device wants to join" (`PairingWaiting`): Review opens the typed-code approval.
 * `pairingApprovalStore` is module-global, so the LAST mounted pairing specimen owns the list — use one pairing
 * specimen per page. Approve/Reject hit the mock REST (a wrong-code answer), never a server.
 * See change: add-welcome-tutorial (task 5.3).
 */
import { useLayoutEffect } from "react";
import { PairingWaiting } from "../../components/settings/pages/DevicesPairing.js";
import { pairingApprovalStore } from "../../lib/pairing/pairing-approval-store.js";
import type { PairingFixture } from "../fixtures/pairing.js";

export default function PairingRequests({ fixture }: { fixture: PairingFixture }) {
  useLayoutEffect(() => {
    const now = Date.now();
    pairingApprovalStore.setPending(fixture.requests.map(({ ageMinutes, ...p }) => ({ ...p, createdAt: now - ageMinutes * 60_000, expiresAt: now + 4 * 60_000 })));
    return () => pairingApprovalStore.setPending([]);
  }, [fixture]);
  return (
    <div className="w-full max-w-[640px]" data-testid="specimen-pairing">
      <PairingWaiting />
    </div>
  );
}
