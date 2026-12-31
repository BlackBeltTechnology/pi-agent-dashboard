/**
 * Shared lazy loader for server-side DOMPurify (`isomorphic-dompurify`).
 *
 * Lazy: the package builds a jsdom window at import time, so a broken jsdom
 * install fails one sanitize request instead of server boot.
 *
 * Native `require`: a dynamic `import()` of jsdom's CommonJS through a loader
 * can break jsdom's interfaces.js <-> create-element.js require cycle
 * (`interfaces.getInterfaceWrapper is not a function`) — it did under jiti, and
 * the native loader's `registerHooks` also sees `require()`. `createRequire`
 * keeps Node's native CJS cycle semantics; `purify-jiti.test.ts` pins that it
 * works under the native loader.
 *
 * jsdom 31 loads the optional native `@napi-rs/canvas` addon when it is installed.
 * Sanitizing untrusted markup must work without it and must never call it:
 * `purify-jiti.test.ts` #E6 and #E10. See change: upgrade-server-libs.
 */
import { createRequire } from "node:module";

type DomPurify = (typeof import("isomorphic-dompurify"))["default"];

const nativeRequire = createRequire(import.meta.url);
let cached: DomPurify | null = null;

export async function loadPurify(): Promise<DomPurify> {
  if (cached) return cached;
  const mod = nativeRequire("isomorphic-dompurify") as { default?: DomPurify } & DomPurify;
  const purify = mod.default ?? mod;
  // Never cache a half-initialised instance: retry on the next call instead.
  if (typeof purify?.sanitize !== "function") {
    throw new Error("DOMPurify unavailable: sanitize() missing (jsdom failed to initialise)");
  }
  // `isSupported === false` means DOMPurify has no DOM and returns its input
  // unchanged: a pass-through must never be used (or cached). Throw so every
  // caller (EML, DOCX, PlantUML, AsciiDoc) fails closed through its existing
  // error path. See change: sanitize-untrusted-rendered-content.
  if (purify.isSupported !== true) {
    throw new Error("DOMPurify unavailable: no DOM support (jsdom failed to initialise)");
  }
  cached = purify;
  return purify;
}
