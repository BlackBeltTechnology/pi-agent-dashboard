/**
 * True when a settled provider error means the provider rejected the API key (HTTP 401 / invalid key).
 * The banner then says "This key was rejected" and points to Settings › Models › Providers instead of
 * rendering the raw body. See change: redesign-settings-ux-and-onboarding (task 17.4).
 */
const REJECTED = /\b401\b|invalid[\s_-]*(x-)?api[\s_-]*key|incorrect api key|authentication_error|unauthori[sz]ed/i;

export function isKeyRejected(message: string | undefined): boolean {
  return !!message && REJECTED.test(message);
}
