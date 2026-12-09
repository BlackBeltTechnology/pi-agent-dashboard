/**
 * Pure frame scrubber (design D7 stripping, D10 placeholders, D1 meta/inert).
 *
 * `scrubFrame(html, ctx)` takes a serialized dashboard `<html>` document and returns a
 * standalone, script-free frame: active content removed, a `noindex` robots meta and the
 * frame's own CSP meta added, `<body inert>`, and run-specific values replaced by stable
 * placeholders. Idempotent: `scrubFrame(scrubFrame(x, c), c) === scrubFrame(x, c)`.
 *
 * No dependencies: a small tag tokenizer (comments, raw-text elements, quoted attributes)
 * drives the stripping; placeholders are plain string/regex replacement on the result.
 *
 * See change: add-public-docs-animated-tutorials.
 */

export interface ScrubContext {
  /** Literal dashboard origins seen in the run, e.g. `http://localhost:18432`. */
  origins?: string[];
  /** Harness ports; `localhost|127.0.0.1|0.0.0.0|[::1]:<port>` become `dashboard.local`. */
  ports?: number[];
  /** Home directory inside the harness. Default `/home/pi` → `~`. */
  homeDir?: string;
  /** Mounted `HOST_CWD` → `~/Projects/<basename>`. */
  hostCwd?: string;
  /** Fixture session ids, in fixture order → `session-N`. */
  sessionIds?: string[];
  /** Walk-created session ids, in creation order → `new-session-N`. */
  walkSessionIds?: string[];
  /** Secret values (seeded auth tokens, proxy key, chat-gateway fakes) → `•••`. */
  tokens?: string[];
}

export const FRAME_CSP =
  "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:";
const HEAD_META = `<meta name="robots" content="noindex"><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}">`;

const PLACEHOLDER_ORIGIN = "http://dashboard.local";
const LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "0.0.0.0", "[::1]"];

// ───────────────────────────── tokenizer ─────────────────────────────

interface Attr {
  name: string;
  value: string | null;
}
interface Tok {
  kind: "text" | "comment" | "decl" | "open" | "close";
  raw: string;
  /** Lower-cased tag name (open/close). */
  name: string;
  /** Original-cased tag name (open). */
  rawName: string;
  attrs: Attr[];
  selfClose: boolean;
}

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
/** Elements whose content is raw text (no child markup parsed). */
const RAW_TEXT = new Set(["script", "style", "textarea", "title", "iframe", "xmp", "noembed", "noframes"]);
/** Elements removed together with their content. */
const REMOVE = new Set(["script", "noscript", "iframe", "object", "embed", "base", "style"]);

const OPEN_TAG = /<([a-zA-Z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/y;
const CLOSE_TAG = /<\/([a-zA-Z][^\s/>]*)[^>]*>/y;
const ATTR = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function parseAttrs(src: string): Attr[] {
  const attrs: Attr[] = [];
  for (const m of src.matchAll(ATTR)) {
    const value = m[2] ?? m[3] ?? m[4] ?? null;
    attrs.push({ name: m[1] as string, value });
  }
  return attrs;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: single-pass tokenizer/state machine over markup; each branch is one rule from the design (D7/D10) and tests pin every one
function tokenize(html: string): Tok[] {
  const toks: Tok[] = [];
  const blank = { name: "", rawName: "", attrs: [] as Attr[], selfClose: false };
  const text = (raw: string): void => {
    if (raw) toks.push({ kind: "text", raw, ...blank });
  };
  const n = html.length;
  let i = 0;
  while (i < n) {
    const lt = html.indexOf("<", i);
    if (lt < 0) {
      text(html.slice(i));
      break;
    }
    if (lt > i) text(html.slice(i, lt));
    i = lt;
    if (html.startsWith("<!--", i)) {
      const end = html.indexOf("-->", i + 4);
      const stop = end < 0 ? n : end + 3;
      toks.push({ kind: "comment", raw: html.slice(i, stop), ...blank });
      i = stop;
      continue;
    }
    const c1 = html[i + 1];
    if (c1 === "!" || c1 === "?") {
      const end = html.indexOf(">", i);
      const stop = end < 0 ? n : end + 1;
      toks.push({ kind: "decl", raw: html.slice(i, stop), ...blank });
      i = stop;
      continue;
    }
    CLOSE_TAG.lastIndex = i;
    const cm = CLOSE_TAG.exec(html);
    if (cm) {
      toks.push({ kind: "close", raw: cm[0], ...blank, name: (cm[1] as string).toLowerCase(), rawName: cm[1] as string });
      i += cm[0].length;
      continue;
    }
    OPEN_TAG.lastIndex = i;
    const om = OPEN_TAG.exec(html);
    if (om) {
      const rawName = om[1] as string;
      let attrSrc = om[2] as string;
      let selfClose = false;
      if (/(^|[\s"'])\/\s*$/.test(attrSrc)) {
        selfClose = true;
        attrSrc = attrSrc.replace(/\/\s*$/, "");
      }
      const name = rawName.toLowerCase();
      toks.push({ kind: "open", raw: om[0], name, rawName, attrs: parseAttrs(attrSrc), selfClose });
      i += om[0].length;
      if (!selfClose && RAW_TEXT.has(name)) {
        const closeRe = new RegExp(`</${name}(?=[\\s/>])`, "i");
        const rest = html.slice(i);
        const cm2 = closeRe.exec(rest);
        const stop = cm2 ? i + cm2.index : n;
        text(html.slice(i, stop));
        i = stop;
      }
      continue;
    }
    text("<");
    i += 1;
  }
  return toks;
}

// ───────────────────────────── helpers ─────────────────────────────

const lc = (s: string): string => s.toLowerCase();
const getAttr = (attrs: Attr[], name: string): string | null | undefined =>
  attrs.find((a) => lc(a.name) === name)?.value;
const hasAttr = (attrs: Attr[], name: string): boolean => attrs.some((a) => lc(a.name) === name);

function openTag(rawName: string, attrs: Attr[], selfClose: boolean): string {
  const parts = attrs.map((a) => (a.value === null ? ` ${a.name}` : ` ${a.name}="${a.value.replace(/"/g, "&quot;")}"`));
  return `<${rawName}${parts.join("")}${selfClose ? "/" : ""}>`;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);?/gi, (_m, h: string) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff)))
    .replace(/&#(\d+);?/g, (_m, d: string) => String.fromCodePoint(Math.min(parseInt(d, 10), 0x10ffff)))
    .replace(/&colon;/gi, ":")
    .replace(/&tab;/gi, "\t")
    .replace(/&newline;/gi, "\n");
}

const isJavascriptUrl = (v: string): boolean =>
  // eslint-disable-next-line no-control-regex
  /^javascript:/i.test(decodeEntities(v).replace(/[\u0000-\u0020]/g, ""));

/** Strip/neutralize attributes of a kept element (D7). Returns a new list. */
function cleanAttrs(name: string, attrs: Attr[]): Attr[] {
  const out: Attr[] = [];
  for (const a of attrs) {
    const an = lc(a.name);
    if (an.startsWith("on") || an === "formaction" || an === "srcdoc") continue;
    if (an === "action" && name === "form") continue;
    if (name === "a" && (an === "href" || an === "xlink:href")) {
      out.push({ name: a.name, value: "#" });
      continue;
    }
    if (a.value !== null && isJavascriptUrl(a.value)) continue;
    out.push(a);
  }
  return out;
}

const ALLOWED_SHEET = /^(?:\.{1,2}\/)*css\/[A-Za-z0-9._-]+\.css$/;
function isAllowedLink(attrs: Attr[]): boolean {
  const rel = (getAttr(attrs, "rel") ?? "").toLowerCase().split(/\s+/);
  const href = getAttr(attrs, "href") ?? "";
  return rel.includes("stylesheet") && ALLOWED_SHEET.test(href);
}

// ───────────────────────────── stripping ─────────────────────────────

const MAX_USE_DEPTH = 8;

function stripActive(html: string): string {
  const toks = tokenize(html);

  /** Index of the token that closes the element opened at `i` (or `i` for void/self-closing). */
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: single-pass tokenizer/state machine over markup; each branch is one rule from the design (D7/D10) and tests pin every one
  const elementEnd = (i: number): number => {
    const t = toks[i] as Tok;
    if (t.kind !== "open" || t.selfClose || VOID.has(t.name)) return i;
    let depth = 0;
    for (let j = i + 1; j < toks.length; j++) {
      const u = toks[j] as Tok;
      if (u.name !== t.name) continue;
      if (u.kind === "open" && !u.selfClose && !VOID.has(u.name)) depth++;
      else if (u.kind === "close") {
        if (depth === 0) return j;
        depth--;
      }
    }
    return toks.length - 1;
  };

  const ids = new Map<string, number>();
  toks.forEach((t, i) => {
    if (t.kind !== "open") return;
    const id = getAttr(t.attrs, "id");
    if (id && !ids.has(id)) ids.set(id, i);
  });

  const out: string[] = [];
  let headDone = false;
  let insertAt = 0; // where a missing <head> goes: after doctype / <html>

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: single-pass tokenizer/state machine over markup; each branch is one rule from the design (D7/D10) and tests pin every one
  const walk = (from: number, to: number, depth: number, stack: ReadonlySet<string>): void => {
    let i = from;
    while (i < to) {
      const t = toks[i] as Tok;
      if (t.kind === "text") {
        out.push(t.raw);
      } else if (t.kind === "comment") {
        // dropped
      } else if (t.kind === "decl") {
        if (/^<!doctype/i.test(t.raw)) {
          out.push(t.raw);
          insertAt = out.length;
        }
      } else if (t.kind === "close") {
        if (!REMOVE.has(t.name) && t.name !== "use") out.push(t.raw);
      } else {
        i = openToken(i, t, depth, stack);
        continue;
      }
      i++;
    }
  };

  /** Handles an open tag at `i`; returns the next token index. */
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: single-pass tokenizer/state machine over markup; each branch is one rule from the design (D7/D10) and tests pin every one
  const openToken = (i: number, t: Tok, depth: number, stack: ReadonlySet<string>): number => {
    const name = t.name;
    if (REMOVE.has(name)) return elementEnd(i) + 1;

    if (name === "meta") {
      const equiv = lc(getAttr(t.attrs, "http-equiv") ?? "");
      const metaName = lc(getAttr(t.attrs, "name") ?? "");
      if (equiv === "refresh" || equiv === "content-security-policy" || metaName === "robots") return i + 1;
    }
    if (name === "link" && !isAllowedLink(t.attrs)) return i + 1;

    if (name === "use") {
      const end = elementEnd(i);
      inlineUse(t, depth, stack);
      return end + 1;
    }

    let attrs = cleanAttrs(name, t.attrs);
    if (name === "body" && !hasAttr(attrs, "inert")) attrs = [...attrs, { name: "inert", value: null }];
    const changed =
      attrs.length !== t.attrs.length || attrs.some((a, k) => a !== t.attrs[k]);
    out.push(changed ? openTag(t.rawName, attrs, t.selfClose) : t.raw);

    if (name === "html") insertAt = out.length;
    if (name === "head" && !headDone) {
      headDone = true;
      out.push(HEAD_META);
    }
    return i + 1;
  };

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: single-pass tokenizer/state machine over markup; each branch is one rule from the design (D7/D10) and tests pin every one
  const inlineUse = (t: Tok, depth: number, stack: ReadonlySet<string>): void => {
    const ref = getAttr(t.attrs, "href") ?? getAttr(t.attrs, "xlink:href");
    if (!ref?.startsWith("#") || depth >= MAX_USE_DEPTH) return;
    const id = ref.slice(1);
    const target = ids.get(id);
    if (target === undefined || stack.has(id)) return;
    const tTok = toks[target] as Tok;
    const tEnd = elementEnd(target);
    const next = new Set(stack).add(id);
    const own = t.attrs.filter((a) => !["href", "xlink:href"].includes(lc(a.name)));
    if (tTok.name === "symbol") {
      const attrs = [...own];
      for (const keep of ["viewbox", "preserveaspectratio"]) {
        const src = tTok.attrs.find((a) => lc(a.name) === keep);
        if (src && !hasAttr(attrs, keep)) attrs.push(src);
      }
      out.push(openTag("svg", cleanAttrs("svg", attrs), false));
      walk(target + 1, tEnd, depth + 1, next);
      out.push("</svg>");
    } else {
      out.push(openTag("g", cleanAttrs("g", own), false));
      walk(target, tEnd + 1, depth + 1, next);
      out.push("</g>");
    }
  };

  walk(0, toks.length, 0, new Set());
  if (!headDone) out.splice(insertAt, 0, `<head>${HEAD_META}</head>`);
  return out.join("");
}

// ───────────────────────────── placeholders ─────────────────────────────

const reEscape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const htmlEscape = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Left boundary for root paths: not part of a longer path and not already a `~/…` form. */
const PATH_START = "(?<![\\w~.])";
const PATH_END = "(?![\\w-])";

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: single-pass tokenizer/state machine over markup; each branch is one rule from the design (D7/D10) and tests pin every one
function applyPlaceholders(input: string, ctx: ScrubContext): string {
  let s = input;

  // 1. secret values first (longest first; raw and HTML-escaped spellings).
  const tokens = [...new Set((ctx.tokens ?? []).filter(Boolean))].sort((a, b) => b.length - a.length);
  for (const tok of tokens) {
    for (const variant of new Set([tok, htmlEscape(tok)])) s = s.split(variant).join("•••");
  }

  // 2. origin + ports.
  const hostPorts = new Set<string>();
  for (const origin of ctx.origins ?? []) {
    s = s.split(origin).join(PLACEHOLDER_ORIGIN);
    try {
      hostPorts.add(new URL(origin).host);
    } catch {
      /* not a URL: the literal replacement above is all we can do */
    }
  }
  for (const port of ctx.ports ?? []) for (const h of LOOPBACK_HOSTS) hostPorts.add(`${h}:${port}`);
  // Any other loopback host:port the UI prints (a default port in a help line, a URL in a status line).
  s = s.replace(/((?:[a-z][a-z0-9+.-]*:\/\/)?)(?<![\w.-])(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):\d+(?![\w])/gi, "$1dashboard.local");
  if (hostPorts.size) {
    const alt = [...hostPorts].sort((a, b) => b.length - a.length).map(reEscape).join("|");
    s = s.replace(new RegExp(`((?:[a-z][a-z0-9+.-]*:\\/\\/)?)(?<![\\w.-])(?:${alt})(?![\\w])`, "gi"), "$1dashboard.local");
  }

  // 3. paths: HOST_CWD, /fixtures/<name>, /tmp, home.
  if (ctx.hostCwd) {
    const cwd = ctx.hostCwd.replace(/\/+$/, "");
    const base = cwd.split("/").pop() ?? "";
    if (cwd && base) s = s.replace(new RegExp(`${PATH_START}${reEscape(cwd)}${PATH_END}`, "g"), `~/Projects/${base}`);
  }
  // `/fixtures/<name>` and the bare `/fixtures/` the folder header renders as its own parent span.
  s = s.replace(new RegExp(`${PATH_START}/fixtures/`, "g"), "~/Projects/");
  s = s.replace(new RegExp(`${PATH_START}/tmp(?=/|${PATH_END})`, "g"), "~/tmp");
  const home = (ctx.homeDir ?? "/home/pi").replace(/\/+$/, "");
  if (home) s = s.replace(new RegExp(`${PATH_START}${reEscape(home)}${PATH_END}`, "g"), "~");
  // Any other user home (placeholders such as /Users/you/Projects, or a host path that slipped in).
  s = s.replace(new RegExp(`${PATH_START}/(?:Users|home)/[\\w.-]+(?=/|${PATH_END})`, "g"), "~");

  // 4. session ids.
  // Boundaries are hex digits only: ids also appear glued to a dash in test ids (`session-card-<uuid>`).
  const idRe = (id: string): RegExp => new RegExp(`(?<![0-9a-f])${reEscape(id)}(?![0-9a-f])`, "gi");
  (ctx.sessionIds ?? []).forEach((id, k) => {
    if (id) s = s.replace(idRe(id), `session-${k + 1}`);
  });
  (ctx.walkSessionIds ?? []).forEach((id, k) => {
    if (id) s = s.replace(idRe(id), `new-session-${k + 1}`);
  });

  // 4b. any other UUID (request ids, virtual-list row keys): numbered per frame, in order of appearance.
  const seen = new Map<string, string>();
  s = s.replace(/(?<![0-9a-f])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![0-9a-f])/gi, (m) => {
    const key = m.toLowerCase();
    if (!seen.has(key)) seen.set(key, `id-${seen.size + 1}`);
    return seen.get(key) as string;
  });

  // 5. faux markers.
  s = s.replace(/\[\[faux:[^\]]*\]\]/g, "");
  return s;
}

export function scrubFrame(html: string, ctx: ScrubContext = {}): string {
  return applyPlaceholders(stripActive(html), ctx);
}
