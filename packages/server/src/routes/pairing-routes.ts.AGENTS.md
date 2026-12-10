# pairing-routes.ts — index

Server-identity challenge + device-pairing routes. Exports `registerPairingRoutes`,… Operator-only pending/approve-pending/deny (add-pairing-approval-dialog). Revoke + approve operator-only, device bearer 401 short-circuit (harden-server-request-surfaces). → see `pairing-routes.ts.AGENTS.md` Adds `deviceNonce` on challenge, `POST /api/pair/device-status`, `POST /api/pair/device-key`, knock/redeem `deviceKey`/`companion`, `allowCompanion` on approve, held-device operator routes (list/restore/delete-now/companion removal). See change: device-key-mutual-check.
