/**
 * Vite plugin: fold the built JS + CSS into `index.html` and drop them from the bundle, so a build
 * is ONE self-contained file. The dashboard sets that file as the `srcdoc` of an opaque-origin
 * (`sandbox="allow-scripts"`) frame, where no module/stylesheet fetch can be authenticated or
 * pass CORS (design D3). Fails the build when anything else would be emitted (a stray asset
 * would silently 404 inside the frame).
 *
 * See change: add-welcome-tutorial (task 3.1).
 */
import path from "node:path";

/** Make `code` safe inside an inline `<script>`: no `</script`, no `<!--` (script-data escape states). */
export function escapeInlineScript(code) {
  return code.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
}

/** Make `css` safe inside an inline `<style>`. */
function escapeInlineStyle(css) {
  return css.replace(/<\/(style)/gi, "<\\/$1");
}

/** Bundle key of a reference found in the html (`./assets/a.js`, `/assets/a.js`, `../x`), relative to the html's own dir. */
const bundleKey = (ref, htmlDir) => path.posix.normalize(path.posix.join(htmlDir, ref.replace(/^\//, ""))).replace(/^\.\//, "");

/** Pure transform, exported for tests: inline every `<script src>` / `<link rel=stylesheet>` of `html`. */
export function inlineHtml(html, readAsset, htmlDir = ".") {
  const norm = (ref) => bundleKey(ref, htmlDir);
  const used = [];
  let out = html.replace(/<link\b[^>]*\brel="stylesheet"[^>]*>/g, (tag) => {
    const href = /\bhref="([^"]+)"/.exec(tag)?.[1];
    if (!href) return tag;
    const css = readAsset(norm(href));
    if (css === undefined) return tag;
    used.push(norm(href));
    return `<style>${escapeInlineStyle(css)}</style>`;
  });
  out = out.replace(/<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/g, (tag, src) => {
    const js = readAsset(norm(src));
    if (js === undefined) return tag;
    used.push(norm(src));
    return `<script type="module">${escapeInlineScript(js)}</script>`;
  });
  return { html: out, used };
}

export function inlineSingleFile() {
  return {
    name: "welcome-inline-single-file",
    enforce: "post",
    apply: "build",
    // `order: "post"`: Vite's own build-import-analysis rewrites `__VITE_PRELOAD__` in generateBundle;
    // inlining the chunk before that would ship an undefined global.
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const htmlFile = Object.keys(bundle).find((f) => f.endsWith(".html"));
        if (!htmlFile) throw new Error("[inline-single-file] no html entry in the bundle");
        const text = (item) => (item.type === "chunk" ? item.code : String(item.source));
        const { html, used } = inlineHtml(
          text(bundle[htmlFile]),
          (name) => (bundle[name] ? text(bundle[name]) : undefined),
          path.posix.dirname(htmlFile),
        );
        bundle[htmlFile].source = html;
        for (const name of used) delete bundle[name];
        const stray = Object.keys(bundle).filter((f) => f !== htmlFile);
        if (stray.length > 0) throw new Error(`[inline-single-file] not inlined (single-file output required): ${stray.join(", ")}`);
      },
    },
  };
}
