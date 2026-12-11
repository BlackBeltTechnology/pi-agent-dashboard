/**
 * Public surface of the specimen harness (subpath export `@blackbelt-technology/pi-dashboard-web/specimens`,
 * workspace-only raw source — same pattern as `chat-embed`). Consumed by `packages/welcome`.
 * See change: add-welcome-tutorial (tasks 5.2, 5.3).
 */

export type { ErasedSpecimenSpec } from "@blackbelt-technology/dashboard-plugin-runtime/specimens";
export { defineSpecimen, type ErasedSpecimen, type SpecimenEnvSpec, type SpecimenRenderProps, type SpecimenSpec } from "./define.js";
export { createMockApi, type MockApi, type MockHandler, type MockRequest, type MockRoute, mockRoute } from "./mock-api.js";
export { CLIENT_SPECIMENS, FALLBACK_TO_SHOT, type ShotFallback } from "./registry.js";
export { type SpecimenEnv, SpecimenProvider, type SpecimenProviderProps } from "./SpecimenProvider.js";
export { specimenNetworkLog } from "./specimen-host.js";
