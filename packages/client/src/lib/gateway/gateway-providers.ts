/**
 * Client-side provider id. The provider/mode matrix lives in the shared `PROVIDER_MODES`; the Remote access
 * cards group the choices by kind (`components/remote-access/StepBodies.tsx`).
 *
 * See change: add-tunnel-providers; settings-hotfix (the segmented provider/mode controls are retired).
 */
export type GatewayProviderId = "zrok" | "ngrok" | "tailscale" | "zerotier";
