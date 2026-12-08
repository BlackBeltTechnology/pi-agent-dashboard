/**
 * @blackbelt-technology/pi-dashboard-codegraph-driver — barrel.
 * Pure CLI adapter: no pi imports, no kb imports (enforced by a dependency guard test).
 */
export { createDriver, type Driver, type DriverOptions } from "./driver.js";
export { type InstallFailure, type InstallOptions, type InstallResult, installViaNpm } from "./install.js";
export { inspectLock, type LockState, lockPath, pidAlive } from "./lock.js";
export { MAX_QUERY_LENGTH, validateQuery } from "./query.js";
export {
  CODEGRAPH_NPM_PACKAGE,
  CODEGRAPH_PIN,
  INSTALL_HINT,
  isPackagedElectron,
  type ResolveOptions,
  resolveBinary,
  userInstallPrefix,
} from "./resolve-binary.js";
export { DEFAULT_INIT_IDLE_MS, DEFAULT_QUERY_TIMEOUT_MS, DEFAULT_SYNC_TIMEOUT_MS, run, spawnEnv } from "./spawn.js";
export { parseStatus } from "./status.js";
export type * from "./types.js";
export { type WriterKind, WriterQueue } from "./writer-queue.js";
