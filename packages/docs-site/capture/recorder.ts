/**
 * Frame recorder — the browser half of `Driver.recordFrame` (design D1, D3, D6, D8, D9, D18, D19).
 *
 * `recordFrames(page, req, opts)` records the CURRENT page state as a dark + light frame pair:
 * one application state, the theme flipped by `page.emulateMedia({ colorScheme })` in the live
 * page (so JS-derived colours follow), serialized to a standalone script-free HTML file plus
 * content-addressed stylesheets and assets under `opts.stagingDir` (the staged `frames/` tree):
 *
 *   <target>/<viewport>-<theme>-<n>.html   scrubbed frame (capture/scrub.ts adds CSP, noindex, inert)
 *   css/<sha16>.css                        one per distinct stylesheet (de-duplicated across the pair and frames)
 *   css/fonts.<sha16>.css                  the pinned font sheet, linked first in every frame
 *   assets/<sha16>.<ext>                   images fetched from the page origin; remote and blob: URLs
 *                                          become a neutral data: placeholder
 *   assets/fonts/*.woff2                   the vendored fonts, copied from the vendored `frames/`
 *
 * Pinned fonts (D18). Vendored under `packages/docs-site/frames/assets/fonts/` (committed, Git LFS):
 *   - Inter 400/500/600, latin subset     @fontsource/inter@5.3.1
 *       https://cdn.jsdelivr.net/npm/@fontsource/inter@5.3.1/files/inter-latin-{400,500,600}-normal.woff2
 *       © The Inter Project Authors (https://github.com/rsms/inter), SIL Open Font License 1.1
 *   - JetBrains Mono 400/500/600, latin   @fontsource/jetbrains-mono@5.3.1
 *       https://cdn.jsdelivr.net/npm/@fontsource/jetbrains-mono@5.3.1/files/jetbrains-mono-latin-{400,500,600}-normal.woff2
 *       © The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono), SIL OFL 1.1
 * The sheet maps the dashboard client's UI stack (`-apple-system, BlinkMacSystemFont, 'Segoe UI',
 * Roboto`, packages/client/src/index.css) and monospace stacks (`'SF Mono', Menlo, Monaco,
 * 'Cascadia Code', Consolas, 'Courier New'` + Tailwind's `SFMono-Regular`, `Liberation Mono`) onto
 * them by declaring those family names as aliases. CSS keywords (`system-ui`, `ui-monospace`,
 * `sans-serif`, `monospace`) cannot be aliased by @font-face and keep resolving natively.
 *
 * Known limits: shadow-root content and shadow-root adopted sheets are not serialized; cross-origin
 * stylesheets (unreadable cssRules) are skipped with a warning; stylesheet text is not passed through
 * `scrubFrame` (the HTML is).
 *
 * See change: add-public-docs-animated-tutorials.
 */

import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import type { Loc, ThemeId } from "../src/docs-registry.js";
import { type Box, framePath } from "../src/frames-manifest.js";
import type { RecordedFrame, RecordRequest } from "./lib.js";
import { type ScrubContext, scrubFrame } from "./scrub.js";

export interface RecorderOpts {
  /** Staging root of `frames/`: frames, `css/` and `assets/` are written under it. */
  stagingDir: string;
  /** Run context for `scrubFrame`. */
  scrub: ScrubContext;
  /** `data-testid` / `id` values of canvases that may be recorded as `data:` images (D6). */
  safeCanvases?: string[];
  /** Resolves a `Loc` (for `req.crop`); default `locate`. */
  locate?: (loc: Loc) => Locator;
  /** Directory holding the vendored `assets/fonts/*.woff2`; default `packages/docs-site/frames`. */
  fontsDir?: string;
  /** Receives non-fatal findings (unreadable sheet, failed asset fetch). */
  onWarn?: (message: string) => void;
}

const THEME_ORDER: readonly ThemeId[] = ["dark", "light"];
const VENDORED_FRAMES = fileURLToPath(new URL("../frames/", import.meta.url));

// ── Locator resolution ───────────────────────────────────────────────────

export function locate(page: Page, loc: Loc): Locator {
  if ("testid" in loc) return page.getByTestId(loc.testid).first();
  if ("css" in loc) return page.locator(loc.css).first();
  if ("anyOf" in loc) return loc.anyOf.map((l) => locate(page, l)).reduce((a, b) => a.or(b)).first();
  const scope = loc.within ? page.getByTestId(loc.within) : page;
  return scope.getByText(loc.regex ? new RegExp(loc.text, "i") : loc.text, { exact: !loc.regex }).first();
}

// ── Pinned font sheet (D18) ──────────────────────────────────────────────

const FONT_WEIGHTS = [400, 500, 600] as const;
const SANS_FILE = (w: number): string => `inter-latin-${w}-normal.woff2`;
const MONO_FILE = (w: number): string => `jetbrains-mono-latin-${w}-normal.woff2`;
const SANS_FAMILIES = ["Inter", "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto"] as const;
const MONO_FAMILIES = [
  "JetBrains Mono", "SF Mono", "SFMono-Regular", "Menlo", "Monaco", "Cascadia Code", "Consolas", "Liberation Mono", "Courier New",
] as const;

/** Every vendored font file, in sheet order. */
export const FONT_FILES: readonly string[] = FONT_WEIGHTS.flatMap((w) => [SANS_FILE(w), MONO_FILE(w)]);

/** The pinned font sheet; `url` maps a woff2 file name to the URL written into `src`. */
export function fontsSheetCss(url: (file: string) => string): string {
  const faces: string[] = [];
  const add = (families: readonly string[], file: (w: number) => string): void => {
    for (const family of families) {
      for (const w of FONT_WEIGHTS) {
        faces.push(
          `@font-face{font-family:"${family}";font-style:normal;font-weight:${w};font-display:block;src:url(${url(file(w))}) format("woff2")}`,
        );
      }
    }
  };
  add(SANS_FAMILIES, SANS_FILE);
  add(MONO_FAMILIES, MONO_FILE);
  return `${faces.join("\n")}\n`;
}

const sha16 = (data: string | Buffer): string => createHash("sha256").update(data).digest("hex").slice(0, 16);

/** Staged sheet: `../assets/fonts/<file>` from `css/`. Pinned by content, so the name is stable. */
export function pinnedFontsSheet(): { rel: string; css: string } {
  const css = fontsSheetCss((file) => `../assets/fonts/${file}`);
  return { rel: `css/fonts.${sha16(css)}.css`, css };
}

const FONT_ROUTE = "**/__pi-docs-fonts__/*";
const fontRouted = new WeakSet<Page>();

/** Inject the pinned fonts into the live page once (so capture layout equals reader layout), then wait for them. */
async function ensureFonts(page: Page, fontsDir: string): Promise<void> {
  if (!fontRouted.has(page)) {
    const dir = join(fontsDir, "assets", "fonts");
    for (const file of FONT_FILES) {
      if (!existsSync(join(dir, file))) throw new Error(`vendored font missing: ${join(dir, file)}`);
    }
    await page.route(FONT_ROUTE, (route) => {
      const file = decodeURIComponent(new URL(route.request().url()).pathname.split("/").pop() ?? "");
      if (!FONT_FILES.includes(file)) return route.fulfill({ status: 404 });
      return route.fulfill({
        body: readFileSync(join(dir, file)),
        contentType: "font/woff2",
        headers: { "access-control-allow-origin": "*" },
      });
    });
    fontRouted.add(page);
  }
  const css = fontsSheetCss((file) => `/__pi-docs-fonts__/${file}`);
  await page.evaluate(
    (text) => {
      if (document.querySelector("style[data-pi-docs-fonts]")) return;
      const style = document.createElement("style");
      style.setAttribute("data-pi-docs-fonts", "");
      style.textContent = text;
      (document.head ?? document.documentElement).append(style);
    },
    css,
  );
  await fontsReady(page);
}

/** Force a layout so used faces start loading, then wait for them. */
async function fontsReady(page: Page): Promise<void> {
  await page.evaluate(async () => {
    void document.documentElement.offsetHeight;
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    await document.fonts.ready;
  });
}

/** Two animation frames + 50 ms, so theme listeners and observers have reacted. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );
  await page.waitForTimeout(50);
  await fontsReady(page);
}

// ── In-page serializer ───────────────────────────────────────────────────

interface SnapshotArg {
  theme: ThemeId;
  safeCanvases: string[];
}
interface Snapshot {
  /** Document HTML; assets are `__PIASSET<n>__`, sheet links `__PISHEET<n>__` / `__PIFONTS__`. */
  html: string;
  /** Sheet CSS in cascade order; assets are `__PIASSET<n>__`. */
  sheets: string[];
  /** Absolute URLs behind `__PIASSET<n>__`. */
  urls: string[];
  warnings: string[];
}

/**
 * Runs inside the page (self-contained: no closure variables). Clones the DOM, bakes state, scroll and
 * canvases into the clone, serializes the CSSOM with media resolution, and tokenizes asset URLs.
 */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: browser-side snapshot/serialiser: one ordered DOM walk whose passes (state, scroll, canvas, css, assets) must stay in sequence; splitting hides that order
function snapshotPage(arg: SnapshotArg): Snapshot {
  const urls: string[] = [];
  const urlIndex = new Map<string, number>();
  const warnings: string[] = [];
  const baseHref = document.baseURI;

  // ── asset URLs → tokens ──
  const assetToken = (raw: string, base: string): string => {
    const v = raw.trim();
    if (v === "" || v.startsWith("#") || /^data:/i.test(v) || /^__PIASSET\d+__$/.test(v)) return v;
    let abs: string;
    try {
      abs = new URL(v, base).href;
    } catch {
      return v;
    }
    let idx = urlIndex.get(abs);
    if (idx === undefined) {
      idx = urls.length;
      urls.push(abs);
      urlIndex.set(abs, idx);
    }
    return `__PIASSET${idx}__`;
  };
  const CSS_URL = /url\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^)"'\s][^)]*?))\s*\)/gi;
  const rewriteCssUrls = (css: string, base: string): string =>
    css.replace(CSS_URL, (whole, dq: string | undefined, sq: string | undefined, bare: string | undefined) => {
      const raw = dq ?? sq ?? bare ?? "";
      const t = assetToken(raw, base);
      return t === raw.trim() ? whole : `url(${t})`;
    });
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: browser-side snapshot/serialiser: one ordered DOM walk whose passes (state, scroll, canvas, css, assets) must stay in sequence; splitting hides that order
  const rewriteSrcset = (value: string): string => {
    const out: string[] = [];
    let i = 0;
    const n = value.length;
    while (i < n) {
      while (i < n && /[\s,]/.test(value[i] as string)) i++;
      let j = i;
      while (j < n && !/\s/.test(value[j] as string)) j++;
      let url = value.slice(i, j);
      i = j;
      if (!url) break;
      let desc = "";
      if (url.endsWith(",")) url = url.replace(/,+$/, "");
      else {
        const start = i;
        let depth = 0;
        while (i < n && !(value[i] === "," && depth === 0)) {
          if (value[i] === "(") depth++;
          else if (value[i] === ")") depth--;
          i++;
        }
        desc = value.slice(start, i).trim();
      }
      if (url) out.push(`${assetToken(url, baseHref)}${desc ? ` ${desc}` : ""}`);
    }
    return out.join(", ");
  };

  // ── media resolution (D8, D19) ──
  const FEATURE = String.raw`\(\s*(?:any-)?(?:hover|pointer)\s*(?::\s*[\w-]+)?\s*\)|\(\s*prefers-(?:color-scheme|reduced-motion)\s*(?::\s*[\w-]+)?\s*\)`;
  const FEATURE_ANY = new RegExp(FEATURE, "gi");
  const FEATURE_ONLY = new RegExp(`^(?:${FEATURE})$`, "i");
  const splitTop = (text: string): string[] => {
    const parts: string[] = [];
    let depth = 0;
    let cur = "";
    for (const ch of text) {
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      if (ch === "," && depth === 0) {
        parts.push(cur);
        cur = "";
      } else cur += ch;
    }
    parts.push(cur);
    return parts.map((p) => p.trim()).filter(Boolean);
  };
  /** `null`: never applies (drop); `""`: always applies (unwrap); otherwise the width-style remainder to keep. */
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: browser-side snapshot/serialiser: one ordered DOM walk whose passes (state, scroll, canvas, css, assets) must stay in sequence; splitting hides that order
  const resolveMedia = (text: string): string | null => {
    const kept: string[] = [];
    for (const q of splitTop(text)) {
      FEATURE_ANY.lastIndex = 0;
      if (!FEATURE_ANY.test(q)) {
        kept.push(q);
        continue;
      }
      FEATURE_ANY.lastIndex = 0;
      if (/\b(?:or|not)\b|\(\(/i.test(q)) {
        if (!/width|height|aspect-ratio|resolution|orientation|device-/i.test(q)) {
          if (window.matchMedia(q).matches) return "";
          continue;
        }
        kept.push(q.replace(FEATURE_ANY, (m) => (window.matchMedia(m).matches ? "(min-width: 0px)" : "(min-width: 99999px)")));
        continue;
      }
      let possible = true;
      const rest: string[] = [];
      for (const part of q.split(/\s+and\s+/i).map((p) => p.trim())) {
        if (FEATURE_ONLY.test(part)) {
          if (!window.matchMedia(part).matches) possible = false;
        } else rest.push(part);
      }
      if (!possible) continue;
      if (rest.every((p) => /^(?:only\s+)?(?:all|screen)$/i.test(p))) return "";
      kept.push(rest.join(" and "));
    }
    return kept.length ? kept.join(", ") : null;
  };

  // ── CSSOM → text ──
  const GROUPING = new Set(["CSSLayerBlockRule", "CSSSupportsRule", "CSSContainerRule", "CSSScopeRule", "CSSStartingStyleRule"]);
  const serRules = (rules: CSSRuleList): string => Array.from(rules, serRule).join("");
  const serSheet = (sheet: CSSStyleSheet): string => {
    if (sheet.disabled) return "";
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      warnings.push(`stylesheet not readable (cross-origin?): ${sheet.href ?? "(inline)"}`);
      return "";
    }
    const base = sheet.href ?? baseHref;
    const inner = rewriteCssUrls(serRules(rules), base);
    const media = sheet.media?.mediaText;
    if (!media) return inner;
    const r = resolveMedia(media);
    return r === null ? "" : r === "" ? inner : `@media ${r}{${inner}}`;
  };
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: browser-side snapshot/serialiser: one ordered DOM walk whose passes (state, scroll, canvas, css, assets) must stay in sequence; splitting hides that order
  function serRule(rule: CSSRule): string {
    const kind = rule.constructor.name;
    if (rule instanceof CSSMediaRule) {
      const r = resolveMedia(rule.media.mediaText);
      if (r === null) return "";
      const inner = serRules(rule.cssRules);
      return r === "" ? inner : `@media ${r}{${inner}}`;
    }
    if (rule instanceof CSSImportRule) {
      if (!rule.styleSheet) return "";
      const imp = rule as unknown as { layerName?: string | null; supportsText?: string | null };
      let css = serSheet(rule.styleSheet);
      if (imp.supportsText) css = `@supports ${imp.supportsText}{${css}}`;
      if (imp.layerName !== undefined && imp.layerName !== null) css = `@layer ${imp.layerName}{${css}}`;
      return css;
    }
    if (kind === "CSSNestedDeclarations") return `${(rule as CSSStyleRule).style.cssText};`;
    if (rule instanceof CSSStyleRule) {
      if (rule.cssRules.length === 0) return rule.cssText;
      return `${rule.selectorText}{${rule.style.cssText}${rule.style.cssText ? ";" : ""}${serRules(rule.cssRules)}}`;
    }
    if (GROUPING.has(kind)) {
      const text = rule.cssText;
      return `${text.slice(0, text.indexOf("{")).trim()}{${serRules((rule as CSSGroupingRule).cssRules)}}`;
    }
    return rule.cssText;
  }

  const sheets: string[] = [];
  const addSheet = (sheet: CSSStyleSheet): void => {
    const owner = sheet.ownerNode as Element | null;
    if (owner?.hasAttribute?.("data-pi-docs-fonts")) return;
    const css = serSheet(sheet).trim();
    if (css) sheets.push(css);
  };
  for (const sheet of Array.from(document.styleSheets)) addSheet(sheet);
  for (const sheet of document.adoptedStyleSheets ?? []) addSheet(sheet);

  // ── DOM clone ──
  const root = document.documentElement;
  const live: Element[] = [root, ...Array.from(root.querySelectorAll("*"))];
  const clone = root.cloneNode(true) as HTMLElement;
  const cloned: Element[] = [clone, ...Array.from(clone.querySelectorAll("*"))];

  const NEVER_BAKE_VALUE = new Set(["file", "button", "submit", "reset", "image", "hidden"]);
  const safe = new Set(arg.safeCanvases);
  const fixed = (n: number): string => `${Math.round(n * 100) / 100}px`;

  const bakeScroll = (el: Element, dom: Element, left: number, top: number, sized: boolean): void => {
    const cs = getComputedStyle(el);
    const wrap = document.createElement("div");
    wrap.setAttribute("data-pi-scroll", "");
    const display = cs.display;
    const layout = /flex/.test(display) ? "flex" : /grid/.test(display) ? "grid" : "block";
    let style = `display:${layout};transform:translate(${fixed(-left)},${fixed(-top)});`;
    if (sized) {
      // Border box = the container's padding box; margin box = its content box, so content stays put.
      const pt = parseFloat(cs.paddingTop);
      const pr = parseFloat(cs.paddingRight);
      const pb = parseFloat(cs.paddingBottom);
      const pl = parseFloat(cs.paddingLeft);
      style +=
        `box-sizing:border-box;flex:none;min-width:0;align-self:flex-start;justify-self:start;` +
        `width:${fixed((el as HTMLElement).clientWidth)};height:${fixed((el as HTMLElement).clientHeight)};` +
        `margin:${fixed(-pt)} ${fixed(-pr)} ${fixed(-pb)} ${fixed(-pl)};padding:${fixed(pt)} ${fixed(pr)} ${fixed(pb)} ${fixed(pl)};`;
      if (layout === "flex") {
        style += `flex-direction:${cs.flexDirection};flex-wrap:${cs.flexWrap};align-items:${cs.alignItems};align-content:${cs.alignContent};justify-content:${cs.justifyContent};gap:${cs.rowGap} ${cs.columnGap};`;
      } else if (layout === "grid") {
        style += `grid-template-columns:${cs.gridTemplateColumns};grid-template-rows:${cs.gridTemplateRows};grid-auto-flow:${cs.gridAutoFlow};grid-auto-columns:${cs.gridAutoColumns};grid-auto-rows:${cs.gridAutoRows};align-items:${cs.alignItems};align-content:${cs.alignContent};justify-content:${cs.justifyContent};justify-items:${cs.justifyItems};gap:${cs.rowGap} ${cs.columnGap};`;
      }
    }
    wrap.setAttribute("style", style);
    while (dom.firstChild) wrap.append(dom.firstChild);
    dom.append(wrap);
    (dom as HTMLElement).style.setProperty("overflow", "hidden", "important");
  };

  for (let i = 0; i < live.length; i++) {
    const el = live[i] as Element;
    const dom = cloned[i] as Element;
    const tag = el.tagName.toLowerCase();

    // state (D6)
    if (tag === "input") {
      const input = el as HTMLInputElement;
      const type = input.type;
      if (type === "checkbox" || type === "radio") dom.toggleAttribute("checked", input.checked);
      else if (type === "password") dom.removeAttribute("value");
      else if (!NEVER_BAKE_VALUE.has(type)) dom.setAttribute("value", input.value);
    } else if (tag === "textarea") {
      const v = (el as HTMLTextAreaElement).value;
      dom.textContent = v.startsWith("\n") ? `\n${v}` : v;
    } else if (tag === "option") {
      dom.toggleAttribute("selected", (el as HTMLOptionElement).selected);
    }

    // canvases (D6)
    if (tag === "canvas") {
      const canvas = el as HTMLCanvasElement;
      const rect = canvas.getBoundingClientRect();
      const id = canvas.getAttribute("data-testid") ?? canvas.id;
      const cs = getComputedStyle(canvas);
      let data: string | null = null;
      if (safe.has(canvas.getAttribute("data-testid") ?? "\0") || safe.has(canvas.id || "\0")) {
        try {
          data = canvas.toDataURL("image/png");
        } catch {
          warnings.push(`safe canvas ${id} could not be exported (tainted); recorded as a placeholder`);
        }
      }
      const rep = document.createElement(data ? "img" : "div");
      for (const a of Array.from(canvas.attributes)) {
        if (a.name !== "width" && a.name !== "height") rep.setAttribute(a.name, a.value);
      }
      if (data) rep.setAttribute("src", data);
      else rep.setAttribute("data-pi-placeholder", "canvas");
      const display = cs.display === "inline" ? "inline-block" : cs.display;
      const box = `display:${display};box-sizing:border-box;width:${fixed(rect.width)};height:${fixed(rect.height)};`;
      rep.setAttribute("style", `${rep.getAttribute("style") ?? ""};${box}${data ? "" : "background:rgba(128,128,128,.25);"}`);
      dom.replaceWith(rep);
      continue;
    }

    // inline style url() + asset attributes (D9)
    const styleAttr = dom.getAttribute("style");
    if (styleAttr?.includes("url(")) dom.setAttribute("style", rewriteCssUrls(styleAttr, baseHref));
    if (tag === "img" || tag === "source" || tag === "image" || (tag === "input" && (el as HTMLInputElement).type === "image")) {
      if (tag === "source" && dom.parentElement && /^(?:video|audio)$/i.test(dom.parentElement.tagName)) {
        dom.remove();
        continue;
      }
      for (const name of ["src", "href", "xlink:href"]) {
        const v = dom.getAttribute(name);
        if (v !== null && (name === "src" || tag === "image")) dom.setAttribute(name, assetToken(v, baseHref));
      }
      const srcset = dom.getAttribute("srcset");
      if (srcset !== null) dom.setAttribute("srcset", rewriteSrcset(srcset));
    } else if (tag === "video" || tag === "audio") {
      dom.removeAttribute("src");
      const poster = dom.getAttribute("poster");
      if (poster !== null) dom.setAttribute("poster", assetToken(poster, baseHref));
    } else if (tag === "track") {
      dom.remove();
      continue;
    }

    // scroll (D6)
    if (tag !== "html" && tag !== "body" && tag !== "textarea" && tag !== "input" && tag !== "select") {
      const { scrollLeft, scrollTop } = el as HTMLElement;
      if (scrollLeft || scrollTop) bakeScroll(el, dom, scrollLeft, scrollTop, true);
    }
  }

  const viewportScroller = document.scrollingElement;
  if (viewportScroller && (viewportScroller.scrollLeft || viewportScroller.scrollTop)) {
    const bodyClone = clone.querySelector("body");
    if (bodyClone && document.body) {
      bakeScroll(document.body, bodyClone, viewportScroller.scrollLeft, viewportScroller.scrollTop, false);
      clone.style.setProperty("overflow", "hidden", "important");
    }
  }

  // the recorded theme also decides `color-scheme`-dependent colours (light-dark(), form controls)
  const scheme = getComputedStyle(root).colorScheme;
  if (/\bdark\b/.test(scheme) && /\blight\b/.test(scheme)) clone.style.setProperty("color-scheme", arg.theme);

  // stylesheets: drop every inline/linked sheet, link the serialized ones (fonts first)
  for (const node of Array.from(clone.querySelectorAll('style, link[rel~="stylesheet" i]'))) node.remove();
  const head = clone.querySelector("head") ?? clone.insertBefore(document.createElement("head"), clone.firstChild);
  if (!head.querySelector("meta[charset]")) {
    const meta = document.createElement("meta");
    meta.setAttribute("charset", "utf-8");
    head.insertBefore(meta, head.firstChild);
  }
  const link = (href: string): void => {
    const l = document.createElement("link");
    l.setAttribute("rel", "stylesheet");
    l.setAttribute("href", href);
    head.append(l);
  };
  link("__PIFONTS__");
  sheets.forEach((_s, i) => link(`__PISHEET${i}__`));

  return { html: `<!DOCTYPE html>\n${clone.outerHTML}`, sheets, urls, warnings };
}

// ── Node side: assets, sheets, files ─────────────────────────────────────

const PLACEHOLDER_DATA = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const MAX_ASSET_BYTES = 5 * 1024 * 1024;
const EXT_BY_TYPE: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/avif": "avif",
  "image/svg+xml": "svg", "image/x-icon": "ico", "image/vnd.microsoft.icon": "ico", "image/bmp": "bmp",
  "font/woff2": "woff2", "font/woff": "woff", "font/ttf": "ttf", "font/otf": "otf", "application/font-woff": "woff",
  "application/font-woff2": "woff2", "application/vnd.ms-fontobject": "eot",
};

function writeOnce(path: string, data: string | Buffer): void {
  if (existsSync(path)) return;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

/** Fetches page-origin assets, stores them content-addressed, and answers `assets/<file>` per URL. */
function assetStore(page: Page, opts: RecorderOpts, origin: string) {
  const cache = new Map<string, string | null>();
  const warn = (msg: string): void => opts.onWarn?.(msg);
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: browser-side snapshot/serialiser: one ordered DOM walk whose passes (state, scroll, canvas, css, assets) must stay in sequence; splitting hides that order
  return async (url: string): Promise<string | null> => {
    if (cache.has(url)) return cache.get(url) ?? null;
    let rel: string | null = null;
    try {
      const u = new URL(url);
      if ((u.protocol === "http:" || u.protocol === "https:") && u.origin === origin) {
        const res = await page.context().request.get(url);
        if (!res.ok()) warn(`asset ${u.pathname}: HTTP ${res.status()}; recorded as a placeholder`);
        else {
          const body = await res.body();
          const type = (res.headers()["content-type"] ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
          const ext = EXT_BY_TYPE[type] ?? (/\.([a-z0-9]{2,5})$/i.exec(u.pathname)?.[1]?.toLowerCase() ?? "bin");
          const unsafeSvg = ext === "svg" && /<script\b|\son[a-z]+\s*=|javascript:/i.test(body.toString("utf8"));
          if (body.length > MAX_ASSET_BYTES) warn(`asset ${u.pathname}: ${body.length} bytes exceeds the cap; recorded as a placeholder`);
          else if (unsafeSvg) warn(`asset ${u.pathname}: SVG with active content; recorded as a placeholder`);
          else {
            rel = `assets/${sha16(body)}.${ext}`;
            writeOnce(join(opts.stagingDir, rel), body);
          }
        }
      }
    } catch (err) {
      warn(`asset ${url}: ${(err as Error).message.split("\n")[0]}; recorded as a placeholder`);
    }
    cache.set(url, rel);
    return rel;
  };
}

/** Replace every `__PIASSET<n>__` with `<prefix><assets/…>` or the neutral placeholder. */
function fillAssets(text: string, prefix: string, files: ReadonlyArray<string | null>): string {
  return text.replace(/__PIASSET(\d+)__/g, (_m, n: string) => {
    const rel = files[Number(n)];
    return rel ? `${prefix}${rel}` : PLACEHOLDER_DATA;
  });
}

/** Stage the pinned font sheet and woff2 files; returns the sheet's path relative to `frames/`. */
function stageFonts(opts: RecorderOpts, fontsDir: string): string {
  const { rel, css } = pinnedFontsSheet();
  writeOnce(join(opts.stagingDir, rel), css);
  for (const file of FONT_FILES) {
    const dest = join(opts.stagingDir, "assets", "fonts", file);
    if (existsSync(dest)) continue;
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(fontsDir, "assets", "fonts", file), dest);
  }
  return rel;
}

const round = (n: number): number => Math.round(n);

/**
 * Record the CURRENT page state as a dark + light frame pair under `opts.stagingDir`.
 * Restores the page's original colour scheme. `files` are relative to `frames/`.
 */
export async function recordFrames(page: Page, req: RecordRequest, opts: RecorderOpts): Promise<RecordedFrame> {
  const fontsDir = opts.fontsDir ?? VENDORED_FRAMES;
  await ensureFonts(page, fontsDir);
  const fontsSheet = stageFonts(opts, fontsDir);

  const size = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  let crop: Box | undefined;
  if (req.crop) {
    const b = await (opts.locate ?? ((l: Loc) => locate(page, l)))(req.crop).boundingBox();
    if (!b) throw new Error(`crop target is not on screen: ${JSON.stringify(req.crop)}`);
    crop = { x: round(b.x), y: round(b.y), w: round(b.width), h: round(b.height) };
  }

  const originalDark = await page.evaluate(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  const origin = new URL(await page.evaluate(() => location.href)).origin;
  const fetchAsset = assetStore(page, opts, origin);
  const files = {} as Record<ThemeId, string>;

  try {
    for (const theme of THEME_ORDER) {
      await page.emulateMedia({ colorScheme: theme });
      await settle(page);
      const snap = await page.evaluate(snapshotPage, { theme, safeCanvases: opts.safeCanvases ?? [] });
      for (const w of snap.warnings) opts.onWarn?.(w);

      const assets = await Promise.all(snap.urls.map(fetchAsset));
      const sheetRels = snap.sheets.map((css) => {
        const text = fillAssets(css, "../", assets);
        const rel = `css/${sha16(text)}.css`;
        writeOnce(join(opts.stagingDir, rel), text);
        return rel;
      });

      const rel = framePath(req.target, req.viewport, theme, req.n);
      const up = "../".repeat(rel.split("/").length - 1);
      let html = fillAssets(snap.html, up, assets);
      html = html.replace("__PIFONTS__", `${up}${fontsSheet}`);
      html = html.replace(/__PISHEET(\d+)__/g, (_m, i: string) => `${up}${sheetRels[Number(i)]}`);
      const out = join(opts.stagingDir, rel);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, scrubFrame(html, opts.scrub));
      files[theme] = rel;
    }
  } finally {
    await page.emulateMedia({ colorScheme: null });
    const nowDark = await page.evaluate(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
    if (nowDark !== originalDark) await page.emulateMedia({ colorScheme: originalDark ? "dark" : "light" });
    await settle(page);
  }

  return { files, width: size.width, height: size.height, ...(crop ? { crop } : {}) };
}
