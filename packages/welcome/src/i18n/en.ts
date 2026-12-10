/**
 * English catalog — the SOURCE of the typed keys. `hu.ts` / `zh-CN.ts` must define exactly these
 * keys (compile-time via `Catalog`, runtime via `__tests__/i18n-parity.test.ts`). Content agents
 * add keys here first, then translate. Interpolation: `{name}`.
 * See change: add-welcome-tutorial (task 3.3).
 */
export const en = {
  "app.title": "Welcome to pi-dashboard",
  "app.subtitle": "A guided tour of the dashboard",
  "nav.label": "Tutorial chapters",
  "nav.skipToContent": "Skip to content",
  "chapter.welcome.title": "Welcome & anatomy",
  "chapter.connect-provider.title": "Connect a provider",
  "chapter.model-roles.title": "Model roles",
  "chapter.first-project.title": "Start your first project",
  "chapter.kb-dox.title": "Knowledge base & DOX",
  "chapter.chat.title": "Chat & controlling agents",
  "chapter.extensions.title": "Extensions & plugins",
  "chapter.everyday.title": "Everyday features",
  "chapter.remote.title": "Use it from anywhere",
  "chapter.troubleshooting.title": "Troubleshooting",
  "chapter.loading": "Loading…",
  "sdk.shotMissing": "Screenshot not available: {id}",
  "sdk.specimenPlaceholder": "Live specimen not available yet: {id} ({fixture})",
  "sdk.popClose": "Close",
} as const;

/** Every translatable key. */
export type CatalogKey = keyof typeof en;
/** A complete catalog: every key, string values. */
export type Catalog = Record<CatalogKey, string>;
