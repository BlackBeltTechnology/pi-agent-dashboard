/// <reference types="vite/client" />
/**
 * Build-time constants. `__WELCOME_LANG__` is substituted by Vite `define`: `"en" | "hu" | "zh-CN"`
 * in a per-language build (only that catalog is bundled, plus `en` as the fallback), `"all"` in dev
 * and tests (every catalog; the runtime `lang` message can switch live).
 * See change: add-welcome-tutorial (task 3.3).
 */
declare global {
  const __WELCOME_LANG__: string;
}

export {};
