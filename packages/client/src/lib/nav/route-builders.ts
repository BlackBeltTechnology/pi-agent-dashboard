/**
 * URL builders for shell-owned overlay routes.
 *
 * Centralises URL construction so callsites can call `navigate(buildXxxUrl(...))`
 * instead of inlining the path string. Single point of failure for typos and
 * encoding mistakes; covered by `__tests__/route-builders.test.ts`.
 *
 * Encoding rules:
 *   - `cwd` segments are base64url-encoded via `encodeFolderPath` so they survive
 *     any filesystem characters (spaces, slashes, Unicode).
 *   - All other dynamic segments are `encodeURIComponent`-encoded so kebab-case
 *     slugs and arbitrary user-supplied identifiers (titles, paths) round-trip
 *     through the URL safely.
 *   - `/pi-resource` uses a query string because the resource path is an
 *     absolute filesystem path that may live outside any pinned folder (e.g.
 *     `~/.pi/agent/.../skill.md`). Encoding it as a path segment would be
 *     awkward.
 *
 * See change: overlay-url-routing.
 */
import { encodeFolderPath } from "../util/folder-encoding.js";

/** `/folder/:encodedCwd` — bare directory home page (design D1).
 *  See change: add-directory-home-page. */
export function buildFolderHomeUrl(cwd: string): string {
  return `/folder/${encodeFolderPath(cwd)}`;
}

/** `/folder/:encodedCwd/openspec/:changeName/:artifactId` */
export function buildOpenSpecPreviewUrl(
  cwd: string,
  changeName: string,
  artifactId: string,
): string {
  return `/folder/${encodeFolderPath(cwd)}/openspec/${encodeURIComponent(changeName)}/${encodeURIComponent(artifactId)}`;
}

/** `/folder/:encodedCwd/openspec` — full-page OpenSpec board.
 *  See change: redesign-openspec-board. */
export function buildOpenSpecBoardUrl(cwd: string): string {
  return `/folder/${encodeFolderPath(cwd)}/openspec`;
}

/** `/folder/:encodedCwd/openspec/archive` */
export function buildOpenSpecArchiveUrl(cwd: string): string {
  return `/folder/${encodeFolderPath(cwd)}/openspec/archive`;
}

/** `/folder/:encodedCwd/openspec/archive/:entry/:artifact` — archive artifact deep link.
 *  See change: resolve-archived-attached-proposal. */
export function buildArchiveArtifactUrl(cwd: string, entry: string, artifact: string): string {
  return `/folder/${encodeFolderPath(cwd)}/openspec/archive/${encodeURIComponent(entry)}/${encodeURIComponent(artifact)}`;
}

/** `/folder/:encodedCwd/openspec/specs` */
export function buildOpenSpecSpecsUrl(cwd: string): string {
  return `/folder/${encodeFolderPath(cwd)}/openspec/specs`;
}

/** `/folder/:encodedCwd/pi-resources` */
export function buildPiResourcesUrl(cwd: string): string {
  return `/folder/${encodeFolderPath(cwd)}/pi-resources`;
}

/** `/folder/:encodedCwd/settings[/:page]` — Directory Settings page.
 *  Omits the trailing page segment when `page` is undefined (defaults to
 *  the add-ons page in the route handler). See change:
 *  directory-settings-page-and-scoped-md-editing. */
export function buildFolderSettingsUrl(cwd: string, page?: string, sub?: string): string {
  const base = `/folder/${encodeFolderPath(cwd)}/settings`;
  if (page === undefined) return base;
  const withPage = `${base}/${encodeURIComponent(page)}`;
  return sub ? `${withPage}/${encodeURIComponent(sub)}` : withPage;
}

/** `/folder/:encodedCwd/editor[?focus=terminal]` — folder editor pane. The
 *  optional `focus=terminal` search param requests a one-shot terminal-focused
 *  entry. See change: fix-terminals-action-opens-terminal. */
export function buildFolderEditorUrl(cwd: string, focusTerminal = false): string {
  const base = `/folder/${encodeFolderPath(cwd)}/editor`;
  return focusTerminal ? `${base}?focus=terminal` : base;
}

/** `/pi-resource?path=...&title=...` */
export function buildPiResourceFileUrl(path: string, title: string): string {
  const params = new URLSearchParams();
  params.set("path", path);
  params.set("title", title);
  return `/pi-resource?${params.toString()}`;
}

/** `/session/:id/diff` */
export function buildSessionDiffUrl(sessionId: string): string {
  return `/session/${encodeURIComponent(sessionId)}/diff`;
}

/** `/session/:id/editor?file=<rel>&line=<n>` — internal Monaco editor pane.
 *  See change: add-internal-monaco-editor-pane. */
export function buildEditorUrl(sessionId: string, filePath: string, line?: number): string {
  const params = new URLSearchParams();
  params.set("file", filePath);
  if (line && line > 0) params.set("line", String(line));
  return `/session/${encodeURIComponent(sessionId)}/editor?${params.toString()}`;
}
