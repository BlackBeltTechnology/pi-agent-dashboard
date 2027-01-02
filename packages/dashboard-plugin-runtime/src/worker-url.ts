/**
 * Seam for a plugin's Web Worker script URL. The client's Trusted Types policy
 * accepts only worker scripts it approved, and plugins cannot reach that policy,
 * so the host registers it here at boot. See change: add-dictation-plugin (D8).
 */
type WorkerUrlPolicy = (url: string) => unknown;

let policy: WorkerUrlPolicy | null = null;

/** Host only: install the worker-URL policy. */
export function registerWorkerUrlPolicy(next: WorkerUrlPolicy | null): void {
  policy = next;
}

/**
 * The value to pass to `new Worker(...)` for a script emitted by the client build
 * (`/assets/…`). Throws when the host refuses the URL or installed no policy.
 * Typed `string` because `lib.dom` has no trusted overload for `Worker`.
 */
export function trustedWorkerUrl(url: string): string {
  if (!policy) throw new TypeError(`trustedWorkerUrl: refused ${url}, no host policy`);
  return policy(url) as string;
}
