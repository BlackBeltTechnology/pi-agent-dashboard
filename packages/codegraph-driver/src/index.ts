/**
 * @blackbelt-technology/pi-dashboard-codegraph-driver — barrel.
 * Pure CLI adapter: no pi imports, no kb imports (enforced by a dependency guard test).
 */
export {
  CODEGRAPH_CONFIG_FILENAME,
  CONFIG_LIST_KEYS,
  type ConfigEdit,
  type ConfigIssue,
  type ConfigListKey,
  MAX_PATTERN_LENGTH,
  MAX_PATTERNS_PER_LIST,
  type ReadConfigResult,
  readConfig,
  type ValidateResult,
  validateConfigEdit,
  type WriteConfigOptions,
  type WriteConfigResult,
  writeConfig,
} from "./codegraph-config.js";
export { codegraphDir, codegraphDirName, DEFAULT_CODEGRAPH_DIR } from "./codegraph-dir.js";
export {
  CODEGRAPH_BUILTIN_DEPRIORITIZE_DIRS,
  CODEGRAPH_BUILTIN_SKIP_DIRS,
  type CodegraphPreset,
  PRESET_CANDIDATES,
  type PresetId,
  resolvePreset,
} from "./codegraph-presets.js";
export {
  type ScanOptions,
  type ScanResult,
  type ScanRow,
  scanProject,
} from "./codegraph-scan.js";
export { createDriver, type Driver, type DriverOptions } from "./driver.js";
export {
  appendRecord,
  FAILURE_RECORD_FILE,
  FAILURE_RECORD_MAX_BYTES,
  healAttemptsSinceSuccess,
  latestFailure,
  latestSuccessAt,
  type RecordEntry,
  type RecordEntryType,
  type RecordOptions,
  readLatestFailure,
  readRecord,
  recordPath,
} from "./failure-record.js";
export {
  assessHeal,
  CORRUPTION_RE,
  HEAL_BACKUP_SUFFIX,
  type HealOutcome,
  type HealSkip,
  isCorruptionError,
  ownDatabaseSize,
  runHeal,
} from "./heal.js";
export { type InstallFailure, type InstallOptions, type InstallResult, installViaNpm } from "./install.js";
export {
  inspectLock,
  LOCK_RE,
  type LockFileName,
  type LockHolderKind,
  type LockState,
  lockPath,
  ownIndexExists,
  pidAlive,
  removeStaleLocks,
} from "./lock.js";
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
export {
  type BusyTimeoutInfo,
  DEFAULT_LOCK_WAIT_MS,
  LOCK_WAIT_CAP_MS,
  LOCK_WAIT_INITIAL_MS,
  lockWaitBoundMs,
  type WaitClock,
  type WaitForWriterOptions,
  waitForWriter,
} from "./writer-wait.js";
