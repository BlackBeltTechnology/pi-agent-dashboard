/**
 * Pairing-request fixtures typed from the client's `PendingPairing` (`GET /api/pair/pending` rows).
 * Ages are minutes BEFORE render so the "N min ago" label never reads stale. Invented devices/addresses.
 * See change: add-welcome-tutorial (task 5.3).
 */
import type { PendingPairing } from "../../lib/pairing/pairing-approval-api.js";

export interface PairingFixture {
  /** Rows of the "A device wants to join" list; `ageMinutes` is converted to `createdAt` at mount. */
  requests: Array<Omit<PendingPairing, "createdAt" | "expiresAt"> & { ageMinutes: number }>;
}

const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const PIXEL_UA = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

export const PAIRING_FIXTURES = {
  /** Phone scanned the QR / opened the pairing link; the operator types the 8-digit code it shows. */
  "qr-link": { requests: [{ pendingId: "pend-qr-1", userAgent: IPHONE_UA, remoteAddress: "192.168.1.42", attemptsLeft: 3, provenance: "qr", ageMinutes: 1 }] },
  /** A device on the LAN asked to join (needs "Let devices on this network ask to join"). */
  "lan-request": {
    requests: [{ pendingId: "pend-knock-1", userAgent: PIXEL_UA, remoteAddress: "192.168.1.57", attemptsLeft: 3, provenance: "knock", requesterName: "Anna's phone", unencrypted: true, ageMinutes: 3 }],
  },
} satisfies Record<string, PairingFixture>;
