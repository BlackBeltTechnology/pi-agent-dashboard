/**
 * Home SDK — everything a marker home page needs to live inside the dashboard's sandboxed frame.
 * Structured so it can be split into its own package later (no imports from outside `sdk/` except
 * the shared protocol types). See change: add-welcome-tutorial (task 3.2).
 */
export {
  type AssetError,
  type AssetResult,
  applyRolePreset,
  createHomeClient,
  getHomeClient,
  type HomeClient,
  type HomeClientOptions,
  type HomeState,
  navigate,
  openDialog,
  refreshShots,
  setHomeClient,
  spawn,
} from "./client";
export { DashLink, type DashLinkProps } from "./DashLink";
export {
  type AssetUrl,
  type DashboardTheme,
  useAssetUrl,
  useDashboardLang,
  useDashboardStatus,
  useDashboardTheme,
  useHomeState,
} from "./hooks";
export { DEFAULT_SDK_LABELS, type SdkLabels, SdkLabelsProvider, useSdkLabels } from "./labels";
export { Pop, type PopProps } from "./Pop";
export { frameEnvelope, parseHomeParentMessage } from "./protocol";
export { Shot, type ShotProps, shotPaths } from "./Shot";
export {
  defineSpecimen,
  registerSpecimens,
  Specimen,
  type SpecimenDef,
  type SpecimenProps,
  type SpecimenRegistry,
  type SpecimenRenderProps,
} from "./Specimen";
export { createMemoryStorage, installStorageShim } from "./storage";
export { applyThemeVars } from "./theme";
export { createWindowTransport, type HomeTransport } from "./transport";
