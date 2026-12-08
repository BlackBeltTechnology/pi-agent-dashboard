// Stand-in for `src/lessons-lock.ts` in a `--no-lock` pass child (negative control of lessons-pass-serialize.test.ts): `tryPassLock` always
// succeeds, nothing else changes. See change: context-manager-kernel (task 13.4).
import type { PassLock } from "../../lessons-lock.js";

export { isBusyError, type PassHooks, type PassLock, passHooks, setPassHooksForTest, sleep } from "../../lessons-lock.js";
export const tryPassLock = (): PassLock => ({ release: () => {} });
