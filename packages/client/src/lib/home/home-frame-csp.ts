/**
 * Meta CSP for a home page's `srcdoc`. The frame (opaque origin) inherits only the dashboard's CSP,
 * whose `connect-src` may allow `wss:` hosts, so a marker page could otherwise exfiltrate what the
 * `asset` verb hands it. This policy gives the page no network at all: inline script/style, and
 * `blob:` / `data:` media only (what the bridge `asset` round trip produces).
 *
 * `withHomeFrameCsp` puts the `<meta>` FIRST in the document, behind a `<!doctype html>` of our own:
 * a meta CSP applies only to content parsed after it, and locating the page's `<head>` by text could
 * be fooled by a fake `<head>` inside an earlier comment or script. The page's own doctype / `<html>` /
 * `<head>` that follow are merged by the HTML parser as usual (a repeated doctype is ignored).
 *
 * See change: add-welcome-tutorial (home-frame-bridge spec).
 */
export const HOME_FRAME_CSP =
  "default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline' blob:; img-src data: blob:; font-src data: blob:; media-src blob:; connect-src 'none'; form-action 'none'";

const HOME_FRAME_CSP_PREFIX = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${HOME_FRAME_CSP}">`;

export function withHomeFrameCsp(html: string): string {
  return HOME_FRAME_CSP_PREFIX + html;
}
