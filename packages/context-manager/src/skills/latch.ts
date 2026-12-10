// Per-session "forced prompt already logged" latch shared by the kernel's injection and the skills body
// (design D10): exactly one `[context-manager]` forced-prompt line per session, whoever logs it first.
// See change: add-context-manager-skill-search (task 4.2).
const logged = new WeakSet<object>();

/** True when a forced-prompt line was already logged for this session. */
export const forcedLogged = (sessionManager: object): boolean => logged.has(sessionManager);

/** Log `line` once per session through `console.warn`; false when the latch was already set. */
export function logForcedOnce(sessionManager: object, line: string): boolean {
  if (logged.has(sessionManager)) return false;
  logged.add(sessionManager);
  console.warn(line);
  return true;
}
