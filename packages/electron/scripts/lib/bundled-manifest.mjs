/**
 * Manifest rewrite applied to each bundled workspace package.json in
 * `bundle-server.mjs`. Pure: returns a new object, never mutates the input.
 *
 * - `devDependencies` dropped: npm 10 arborist still resolves workspace dev deps
 *   under `--omit=dev` and crashes in #loadPeerSet.
 * - `scripts.prepare` dropped: e.g. openspec-pipeline's `prepare` calls
 *   `../../scripts/tsc7.mjs`, which does not exist in the bundle, so `npm install`
 *   would fail. Other scripts stay; an emptied `scripts` object is removed.
 *
 * See change: dashboard-grant-pipeline-trust (D1 Electron).
 */
export function rewriteBundledManifest(pkgJson) {
  const out = { ...pkgJson };
  delete out.devDependencies;
  if (out.scripts && typeof out.scripts === "object") {
    const { prepare: _prepare, ...rest } = out.scripts;
    if (Object.keys(rest).length > 0) out.scripts = rest;
    else delete out.scripts;
  }
  return out;
}
