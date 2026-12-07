// Module-resolution hook of helpers/lessons-pass-child.ts `--no-lock`: the kernel's own `./lessons-lock.js` import (tsx may already have rewritten it to `.ts`) (from scopes.ts) resolves to
// helpers/lessons-lock-nolock.ts; no other import changes. See change: context-manager-kernel (task 13.4).
export async function resolve(specifier, context, next) {
  if (/^\.\/lessons-lock\.(js|ts)$/.test(specifier) && context.parentURL?.endsWith("/src/scopes.ts")) {
    return { url: new URL("./lessons-lock-nolock.ts", import.meta.url).href, shortCircuit: true };
  }
  return next(specifier, context);
}
