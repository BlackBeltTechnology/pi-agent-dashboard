/**
 * Actionable plugin-load error. A static `import` of a first-party workspace package that is not linked into
 * `node_modules` (a checkout updated past a merge that added a workspace package, before `pnpm install`; a
 * worktree without an install; a stale bundle) fails with a bare Node "Cannot find package '@blackbelt-technology/…'".
 * The loader appends what to do about it to the logged and surfaced message.
 *
 * See change: codegraph-project-config-wizard (task 6.3).
 */
const MISSING_FIRST_PARTY = /Cannot find (?:package|module) '(@blackbelt-technology\/[^'/]+)/;

export function explainPluginLoadError(message: string): string {
  const m = MISSING_FIRST_PARTY.exec(message);
  if (!m) return message;
  return `${message} — the first-party workspace package ${m[1]} is not linked into node_modules. In a checkout or worktree run \`pnpm install\` (workspace packages are linked by it); in a packaged app update or reinstall the app.`;
}
