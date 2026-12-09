import { describe, expect, it } from "vitest";
import { type ScrubContext, scrubFrame } from "../scrub.js";

const CSP =
  "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:";

const EMPTY: ScrubContext = {};

describe("scrubFrame active content (E12)", () => {
  const dirty = [
    "<!doctype html><html><head>",
    '<meta charset="utf-8">',
    '<meta http-equiv="refresh" content="0;url=http://evil.test">',
    '<base href="http://evil.test/">',
    '<link rel="modulepreload" href="/assets/main.js">',
    '<link rel="stylesheet" href="../css/abcdef0123456789.css">',
    '<link rel="stylesheet" href="https://cdn.test/x.css">',
    "<style>.x { color: red }</style>",
    "<script>alert('x > y </b>')</script>",
    "</head><body class=\"app\" onload=\"boot()\">",
    '<svg style="display:none"><symbol id="i" viewBox="0 0 16 16"><path d="M0 0h16v16z"/></symbol></svg>',
    '<button onclick="go()" ONMOUSEOVER=\'x()\' formaction="/post">Go</button>',
    '<form action="/submit"><input value="v"></form>',
    '<a href="javascript:alert(1)">bad</a>',
    '<a href="&#106;avascript:alert(2)">bad2</a>',
    '<a href="https://example.test/x" title="t">ok</a>',
    '<img src="javascript:alert(3)" alt="a">',
    '<object data="x.swf"><param name="a" value="b"></object>',
    '<embed src="x.swf">',
    '<iframe src="http://evil.test"><p>fallback</p></iframe>',
    "<noscript><img src=\"http://track.test/p.gif\"></noscript>",
    '<svg class="icon" width="16" height="16"><use class="u" href="#i"></use></svg>',
    "<p>kept text</p>",
    "<!-- a comment -->",
    "</body></html>",
  ].join("");

  const out = scrubFrame(dirty, EMPTY);

  it("removes every active construct", () => {
    expect(out).not.toMatch(/<script/i);
    expect(out).not.toMatch(/<noscript/i);
    expect(out).not.toMatch(/<iframe/i);
    expect(out).not.toMatch(/<object/i);
    expect(out).not.toMatch(/<embed/i);
    expect(out).not.toMatch(/<base[\s>]/i);
    expect(out).not.toMatch(/http-equiv="refresh"/i);
    expect(out).not.toMatch(/\son[a-z]+\s*=/i);
    expect(out).not.toMatch(/javascript:/i);
    expect(out).not.toMatch(/formaction/i);
    expect(out).not.toMatch(/\saction=/i);
    expect(out).not.toMatch(/modulepreload/i);
    expect(out).not.toMatch(/<style/i);
    expect(out).not.toMatch(/<!--/);
    expect(out).not.toContain("evil.test");
    expect(out).not.toContain("track.test");
    expect(out).not.toContain("cdn.test");
    expect(out).not.toContain("alert(");
  });

  it("keeps the rewritten stylesheet link, plain content and benign attributes", () => {
    expect(out).toContain('<link rel="stylesheet" href="../css/abcdef0123456789.css">');
    expect(out).toContain("<p>kept text</p>");
    expect(out).toContain('title="t"');
    expect(out).toContain('<input value="v">');
    expect(out).toContain('class="app"');
  });

  it("rewrites every anchor href to #", () => {
    const hrefs = [...out.matchAll(/<a\b[^>]*\shref="([^"]*)"/g)].map((m) => m[1]);
    expect(hrefs).toEqual(["#", "#", "#"]);
  });

  it("inlines <use> as the referenced symbol content", () => {
    expect(out).not.toMatch(/<use\b/i);
    // the use was replaced by a nested svg carrying the symbol viewBox + the use's own attributes
    expect(out).toContain('<svg class="u" viewBox="0 0 16 16"><path d="M0 0h16v16z"/></svg>');
  });

  it("drops a <use> whose target cannot be resolved", () => {
    const html = '<html><head></head><body><svg><use href="sprite.svg#a"></use><use href="#nope"/></svg></body></html>';
    const r = scrubFrame(html, EMPTY);
    expect(r).not.toMatch(/<use\b/i);
    expect(r).toContain("<svg></svg>");
  });

  it("adds noindex and the script-free frame CSP as the first head children", () => {
    expect(out).toContain('<meta name="robots" content="noindex">');
    expect(out).toContain(`<meta http-equiv="Content-Security-Policy" content="${CSP}">`);
    expect(out).toMatch(/<head><meta name="robots" content="noindex"><meta http-equiv="Content-Security-Policy"/);
    expect(out.match(/Content-Security-Policy/g)).toHaveLength(1);
    expect(out.match(/name="robots"/g)).toHaveLength(1);
  });

  it("marks the body inert", () => {
    expect(out).toMatch(/<body\b[^>]*\binert\b/);
  });

  it("replaces an existing CSP / robots meta instead of duplicating", () => {
    const html =
      '<html><head><meta http-equiv="Content-Security-Policy" content="script-src \'self\'"><meta name="robots" content="all"></head><body></body></html>';
    const r = scrubFrame(html, EMPTY);
    expect(r).not.toContain("script-src");
    expect(r.match(/Content-Security-Policy/g)).toHaveLength(1);
    expect(r).not.toContain('content="all"');
  });

  it("creates a head when the document has none", () => {
    const r = scrubFrame("<html><body><p>x</p></body></html>", EMPTY);
    expect(r).toMatch(/^<html><head><meta name="robots" content="noindex"><meta http-equiv="Content-Security-Policy"[^>]*><\/head><body inert>/);
  });

  it("does not parse markup inside raw-text elements and escapes nothing it keeps", () => {
    const html =
      '<html><head><script>var s = "<a href=1>";</script></head><body><textarea>a &lt;script&gt; b</textarea><p>after</p></body></html>';
    const r = scrubFrame(html, EMPTY);
    expect(r).toContain("<textarea>a &lt;script&gt; b</textarea>");
    expect(r).toContain("<p>after</p>");
    expect(r).not.toContain("var s");
  });
});

describe("scrubFrame placeholders (E13)", () => {
  const FIX_A = "11111111-1111-4111-8111-111111111111";
  const FIX_B = "22222222-2222-4222-8222-222222222222";
  const WALK = "33333333-3333-4333-8333-333333333333";
  const ctx: ScrubContext = {
    origins: ["http://localhost:18432"],
    ports: [18432, 19000],
    hostCwd: "/Users/dev/work/pi-agent-dashboard",
    sessionIds: [FIX_A, FIX_B],
    walkSessionIds: [WALK],
    tokens: ["tok_SECRET_value_123"],
  };
  const html = [
    "<html><head></head><body>",
    "<p>/home/pi/x</p>",
    "<p>/home/pi</p>",
    "<p>/home/pixel/keep</p>",
    '<span title="/fixtures/sample-git">/fixtures/sample-git</span>',
    "<p>/tmp/inert-folder</p>",
    "<p>/Users/dev/work/pi-agent-dashboard/packages</p>",
    "<p>http://localhost:18432/a</p>",
    "<p>ws://127.0.0.1:19000/ws and localhost:18432</p>",
    `<p>${FIX_A} ${FIX_B} ${FIX_A.toUpperCase()}</p>`,
    `<p>${WALK}</p>`,
    "<p>before [[faux:chat-basic]] after</p>",
    "<p>key tok_SECRET_value_123 end</p>",
    "</body></html>",
  ].join("");
  const out = scrubFrame(html, ctx);

  it("maps paths", () => {
    expect(out).toContain("<p>~/x</p>");
    expect(out).toContain("<p>~</p>");
    // Another user's home is scrubbed too (generic /home/<name> rule), never left half-matched as /home/pi + "xel".
    expect(out).toContain("<p>~/keep</p>");
    expect(out).not.toContain("/home/");
    expect(out).toContain('title="~/Projects/sample-git">~/Projects/sample-git</span>');
    expect(out).toContain("<p>~/tmp/inert-folder</p>");
    expect(out).toContain("<p>~/Projects/pi-agent-dashboard/packages</p>");
    expect(out).not.toContain("/Users/dev");
  });

  it("maps origins and ports", () => {
    expect(out).toContain("<p>http://dashboard.local/a</p>");
    expect(out).toContain("<p>ws://dashboard.local/ws and dashboard.local</p>");
    expect(out).not.toMatch(/localhost|127\.0\.0\.1/);
  });

  it("numbers fixture sessions in fixture order and walk sessions as new-session-N", () => {
    expect(out).toContain("<p>session-1 session-2 session-1</p>");
    expect(out).toContain("<p>new-session-1</p>");
    expect(out).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i);
  });

  it("removes faux markers and masks tokens", () => {
    expect(out).toContain("<p>before  after</p>");
    expect(out).not.toContain("[[faux:");
    expect(out).toContain("<p>key ••• end</p>");
    expect(out).not.toContain("tok_SECRET");
  });

  it("masks a token that appears HTML-escaped", () => {
    const r = scrubFrame("<html><head></head><body>a&amp;b-secret</body></html>", { tokens: ["a&b-secret"] });
    expect(r).toContain("•••");
    expect(r).not.toContain("b-secret");
  });

  it("scrubs a path glued to a dash (test ids) and the bare /fixtures/ parent span", () => {
    const html = '<html><head></head><body><i data-testid="folder-header-leaf-/fixtures/sample-git"></i><span>/fixtures/</span><b>sample-git</b></body></html>';
    const out = scrubFrame(html, EMPTY);
    expect(out).toContain('data-testid="folder-header-leaf-~/Projects/sample-git"');
    expect(out).toContain("<span>~/Projects/</span>");
    expect(out).not.toContain("/fixtures");
    expect(scrubFrame(out, EMPTY)).toBe(out);
  });

  it("replaces a session id glued to a dash in a test id", () => {
    const id = "0190a1b2-0005-7000-8000-00000000d0c5";
    const out = scrubFrame(`<html><head></head><body><i data-testid="session-card-${id}"></i></body></html>`, { ...EMPTY, sessionIds: [id] });
    expect(out).toContain('data-testid="session-card-session-1"');
    expect(out).not.toContain(id);
  });

  it("replaces any other UUID (request ids, row keys) by a numbered placeholder, stable and idempotent", () => {
    const a = "c454525a-19df-47f8-9b73-269e2469d2bc";
    const b = "11111111-2222-4333-8444-555555555555";
    const html = `<html><head></head><body><i data-row-key="ui-${a}"></i><i title="${b}"></i><i title="${a}"></i></body></html>`;
    const out = scrubFrame(html, EMPTY);
    expect(out).toContain('data-row-key="ui-id-1"');
    expect(out).toContain('title="id-2"');
    expect(out).toContain('title="id-1"');
    expect(out).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect(scrubFrame(out, EMPTY)).toBe(out);
  });

  it("maps any user home path (/Users/<name>, /home/<name>) to ~ and any loopback host:port to dashboard.local", () => {
    const html = '<html><head></head><body><p placeholder="/Users/you/Projects/app">/home/someone/x</p><a>Running at http://localhost:8000 and 127.0.0.1:9</a></body></html>';
    const out = scrubFrame(html, EMPTY);
    expect(out).toContain('placeholder="~/Projects/app"');
    expect(out).toContain(">~/x<");
    expect(out).toContain("http://dashboard.local and dashboard.local");
    expect(out).not.toMatch(/\/Users\/|\/home\/|localhost:|127\.0\.0\.1:/);
    expect(scrubFrame(out, EMPTY)).toBe(out);
  });

  it("applies the defaults with an empty context (/home/pi, /fixtures, /tmp)", () => {
    const r = scrubFrame("<html><head></head><body>/home/pi/a /fixtures/f /tmp/t</body></html>", EMPTY);
    expect(r).toContain("~/a ~/Projects/f ~/tmp/t");
  });
});

describe("scrubFrame idempotence (E14)", () => {
  it("is byte-identical when applied again", () => {
    const ctx: ScrubContext = {
      origins: ["http://localhost:18432"],
      ports: [18432],
      hostCwd: "/Users/dev/work/proj",
      sessionIds: ["11111111-1111-4111-8111-111111111111"],
      walkSessionIds: ["33333333-3333-4333-8333-333333333333"],
      tokens: ["tok_SECRET_value_123"],
    };
    const html = [
      "<!doctype html><html lang=en><head><title>T</title>",
      '<link rel="stylesheet" href="../css/fonts.0123abcd.css"><script>x()</script></head>',
      "<body data-x='a\"b' onclick=x><a href=/x class=c>l</a>",
      '<svg><symbol id="s"><circle r="1"/></symbol><use xlink:href="#s" width="8"/></svg>',
      "<p>/home/pi/x /fixtures/a /tmp/b http://localhost:18432/z [[faux:q]] tok_SECRET_value_123",
      "11111111-1111-4111-8111-111111111111 33333333-3333-4333-8333-333333333333</p></body></html>",
    ].join("");
    const once = scrubFrame(html, ctx);
    expect(scrubFrame(once, ctx)).toBe(once);
    expect(scrubFrame(scrubFrame(once, ctx), ctx)).toBe(once);
  });

  it("is idempotent for fragments without head/body", () => {
    const once = scrubFrame("<p onclick=x>a</p>", EMPTY);
    expect(scrubFrame(once, EMPTY)).toBe(once);
  });
});
