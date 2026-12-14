/**
 * Display name of a host OS (`process.platform`) for "Not available on <OS>" copy.
 * An OS the dashboard does not name falls back to the raw platform string.
 * See change: add-platform-scoped-plugin-requirements.
 */
const LABELS: Record<string, string> = { darwin: "macOS", linux: "Linux", win32: "Windows" };

export function platformLabel(platform: string | undefined): string {
  if (!platform) return "this OS";
  return LABELS[platform] ?? platform;
}
