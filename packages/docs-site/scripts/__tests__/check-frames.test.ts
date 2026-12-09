import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { scrubFrame } from "../../capture/scrub.js";
// @ts-expect-error — plain ESM script without type declarations
import { checkFrames, DEFAULT_BUDGETS, main } from "../check-frames.mjs";

type Files = Record<string, string | Buffer>;
interface Manifest {
  files: Record<string, string>;
  targets: Record<string, Record<string, { width: number; height: number; frames: { files: { dark: string; light: string }; caption: string }[] }>>;
}

const CSP = "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:";
const HEAD = `<meta name="robots" content="noindex"><meta http-equiv="Content-Security-Policy" content="${CSP}">`;
const frame = (body = "<p>hi</p>", head = HEAD): string =>
  `<!doctype html><html><head>${head}</head><body inert>${body}</body></html>`;
/** A valid frame of exactly `bytes` bytes. */
const sized = (bytes: number): string => {
  const base = frame("<p></p>").length;
  return frame(`<p>${"x".repeat(bytes - base)}</p>`);
};

const sha = (b: string | Buffer): string => createHash("sha256").update(b).digest("hex");
const POINTER = "version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 123\n";

function write(dir: string, files: Files): void {
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), content);
  }
}
function tree(files: Files, targets: Manifest["targets"] = {}) {
  const dir = mkdtempSync(join(tmpdir(), "frames-"));
  write(dir, files);
  const manifest: Manifest = { files: {}, targets };
  for (const [rel, content] of Object.entries(files)) manifest.files[rel] = sha(content);
  return { dir, manifest };
}
const BIG = { frame: 1e9, walk: 1e9, tree: 1e9 };
const check = (t: { dir: string; manifest: Manifest }, budgets: Partial<typeof BIG> = BIG): string[] =>
  checkFrames({ ...t, budgets: { ...BIG, ...budgets } });

describe("check-frames baseline", () => {
  it("passes a clean tree, an empty tree and an absent directory", () => {
    const t = tree({
      "t/desktop-dark-1.html": frame('<img src="../assets/ab12cd.png"><a href="#">x</a>', `${HEAD}<link rel="stylesheet" href="../css/ab12cd.css">`),
      "css/ab12cd.css": "body{color:red}",
      "assets/ab12cd.png": Buffer.from([1, 2, 3]),
    });
    expect(check(t)).toEqual([]);
    expect(check(tree({}))).toEqual([]);
    expect(check({ dir: join(tmpdir(), "does-not-exist-frames"), manifest: { files: {}, targets: {} } })).toEqual([]);
  });

  it("exports the budgets calibrated from the first full capture (700 KB / 1.5 MB / 50 MB)", () => {
    expect(DEFAULT_BUDGETS).toEqual({ frame: 700 * 1024, walk: 1536 * 1024, tree: 50 * 1024 * 1024 });
  });

  it("is tolerant of manifests without targets and of object file entries", () => {
    const t = tree({ "a.html": frame() });
    const loose = { files: { "a.html": { sha256: sha(frame()) } } };
    expect(checkFrames({ dir: t.dir, manifest: loose, budgets: BIG })).toEqual([]);
    expect(checkFrames({ dir: t.dir, manifest: { files: t.manifest.files } })).toEqual([]);
  });
});

describe("check-frames denylist (E15)", () => {
  const cases: [string, string, string | null][] = [
    ["sk-19", `<p>sk-${"a".repeat(19)}</p>`, null],
    ["sk-20", `<p>sk-${"a".repeat(20)}</p>`, "openai-key"],
    ["sk-placeholder", "<p>sk-... or $ENV_VAR_NAME</p>", null],
    ["jwt", "<p>eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk12345</p>", "jwt"],
    ["users", "<p>/Users/a</p>", "abs-path"],
    ["loopback", "<p>127.0.0.1:9</p>", "loopback-port"],
    ["uuid", "<p>123e4567-e89b-42d3-a456-426614174000</p>", "uuid"],
    ["faux", "<p>[[faux:x]]</p>", "faux-marker"],
  ];
  const files: Files = {};
  for (const [name, body] of cases) files[`d/${name}.html`] = frame(body);
  const errs = check(tree(files));

  for (const [name, , pattern] of cases) {
    it(`${name}: ${pattern ? `fails naming frame and ${pattern}` : "passes"}`, () => {
      const mine = errs.filter((e) => e.startsWith(`d/${name}.html:`));
      if (pattern === null) expect(mine).toEqual([]);
      else {
        expect(mine).toHaveLength(1);
        expect(mine[0]).toContain(pattern);
      }
    });
  }

  it("flags the remaining secret and path shapes", () => {
    const t = tree({
      "s/gh.html": frame("<p>ghp_abcdefghijklmnop12345</p>"),
      "s/pat.html": frame("<p>github_pat_11ABCDEFG0abcdefgh</p>"),
      "s/aws.html": frame("<p>AKIAABCDEFGHIJKLMNOP</p>"),
      "s/gcp.html": frame("<p>AIzaSyA1234567890abcdefghij</p>"),
      "s/home.html": frame("<p>/home/pi/x</p>"),
      "s/fix.html": frame("<p>/fixtures/a</p>"),
      "s/tmp.html": frame("<p>/tmp/a</p>"),
      "s/ok.html": frame("<p>~/tmp/a ~/x http://dashboard.local/a task-description-long-enough-class-name</p>"),
    });
    const e = check(t);
    for (const f of ["gh", "pat", "aws", "gcp", "home", "fix", "tmp"]) expect(e.filter((x) => x.startsWith(`s/${f}.html:`))).toHaveLength(1);
    expect(e.filter((x) => x.startsWith("s/ok.html:"))).toEqual([]);
  });

  it("also scans stylesheets", () => {
    const t = tree({ "css/ab12cd.css": "/* /home/pi/secret */ body{}" });
    expect(check(t).some((x) => x.startsWith("css/ab12cd.css:") && x.includes("abs-path"))).toBe(true);
  });
});

describe("check-frames active content and own CSP (E16)", () => {
  it("fails a frame without CSP and one whose CSP allows scripts, naming both", () => {
    const noCsp = frame("<p>a</p>", '<meta name="robots" content="noindex">');
    const scriptCsp = frame(
      "<p>a</p>",
      `<meta name="robots" content="noindex"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'">`,
    );
    const defaultSelf = frame(
      "<p>a</p>",
      `<meta name="robots" content="noindex"><meta http-equiv="Content-Security-Policy" content="default-src 'self'">`,
    );
    const errs = check(tree({ "c/no.html": noCsp, "c/script.html": scriptCsp, "c/self.html": defaultSelf, "c/ok.html": frame() }));
    expect(errs.filter((e) => e.startsWith("c/no.html:"))).toHaveLength(1);
    expect(errs.filter((e) => e.startsWith("c/script.html:"))).toHaveLength(1);
    expect(errs.filter((e) => e.startsWith("c/self.html:"))).toHaveLength(1);
    expect(errs.some((e) => e.startsWith("c/ok.html:"))).toBe(false);
  });

  it("fails a frame without noindex", () => {
    const e = check(tree({ "n.html": frame("<p>a</p>", `<meta http-equiv="Content-Security-Policy" content="${CSP}">`) }));
    expect(e).toHaveLength(1);
    expect(e[0]).toContain("n.html:");
    expect(e[0]).toContain("noindex");
  });

  it("fails forbidden active content", () => {
    const bad: Record<string, string> = {
      script: "<script>1</script>",
      noscript: "<noscript>x</noscript>",
      iframe: "<iframe></iframe>",
      object: "<object></object>",
      embed: "<embed>",
      base: '<base href="#">',
      style: "<style>a{}</style>",
      use: '<svg><use href="#i"></use></svg>',
      onclick: '<button onclick="x()">b</button>',
      jsurl: '<img src="javascript:alert(1)">',
      formaction: '<button formaction="#">b</button>',
      formactionattr: '<form action="#"></form>',
      anchor: '<a href="https://example.test/">x</a>',
      refresh: '<meta http-equiv="refresh" content="0">',
      comment: "<!-- note -->",
      // HTML parsers read `<!<!-- x -->` as a bogus comment, so the script after it is live: never strip comments.
      commentbypass: "<!<!-- x -->-- <script>1</script> -->",
    };
    const files: Files = {};
    for (const [k, v] of Object.entries(bad)) files[`a/${k}.html`] = frame(v);
    files["a/ok-text.html"] = frame("<p>the onclick= attribute and &lt;script&gt; as text</p>");
    const e = check(tree(files));
    for (const k of Object.keys(bad)) expect(e.some((x) => x.startsWith(`a/${k}.html:`)), k).toBe(true);
    expect(e.some((x) => x.startsWith("a/commentbypass.html:") && /<script>/.test(x))).toBe(true);
    expect(e.some((x) => x.startsWith("a/ok-text.html:"))).toBe(false);
  });
});

describe("check-frames resource confinement (E17)", () => {
  it("fails absolute and remote refs, passes data: and a present css/<sha>.css", () => {
    const t = tree({
      "r/abs.html": frame("<p></p>", `${HEAD}<link rel="stylesheet" href="/assets/x.css">`),
      "r/remote.html": frame('<img src="https://cdn/x.png">'),
      "r/data.html": frame('<img src="data:image/png;base64,iVBORw0KGgo=">'),
      "r/css.html": frame("<p></p>", `${HEAD}<link rel="stylesheet" href="../css/ab12cd.css">`),
      "css/ab12cd.css": "body{}",
    });
    const e = check(t);
    expect(e.filter((x) => x.startsWith("r/abs.html:"))).toHaveLength(1);
    expect(e.filter((x) => x.startsWith("r/remote.html:"))).toHaveLength(1);
    expect(e.filter((x) => x.startsWith("r/data.html:"))).toEqual([]);
    expect(e.filter((x) => x.startsWith("r/css.html:"))).toEqual([]);
  });

  it("fails refs that escape the tree, miss the css/assets layout, or point at absent files", () => {
    const t = tree({
      "r/escape.html": frame('<img src="../../x.png">'),
      "r/elsewhere.html": frame('<img src="../other/x.png">'),
      "r/missing.html": frame('<img src="../assets/zz.png">'),
      "r/proto.html": frame('<img src="//cdn/x.png">'),
      "r/srcset.html": frame('<img srcset="data:image/png;base64,AAA= 1x, https://cdn/y.png 2x">'),
      "r/inline.html": frame('<p style="background:url(https://cdn/z.png)">x</p>'),
    });
    const e = check(t);
    for (const k of ["escape", "elsewhere", "missing", "proto", "srcset", "inline"]) {
      expect(e.filter((x) => x.startsWith(`r/${k}.html:`)), k).toHaveLength(1);
    }
  });

  it("confines url() and @import inside stylesheets", () => {
    const t = tree({
      "css/ab12cd.css": '@font-face{src:url(../assets/fonts/f.woff2)} .a{background:url("data:image/png;base64,AA")} .b{background:url(#f)}',
      "assets/fonts/f.woff2": Buffer.from([1]),
      "css/bad.css": ".a{background:url(https://cdn/x.png)} @import url(../css/ab12cd.css);",
    });
    const e = check(t);
    expect(e.filter((x) => x.startsWith("css/ab12cd.css:"))).toEqual([]);
    expect(e.filter((x) => x.startsWith("css/bad.css:")).length).toBeGreaterThanOrEqual(2);
  });
});

describe("check-frames budgets (E18)", () => {
  it("frame: at the limit passes, +1 B fails naming the frame", () => {
    const t = tree({ "b/ok.html": sized(2000), "b/big.html": sized(2001) });
    const e = check(t, { frame: 2000 });
    expect(e).toHaveLength(1);
    expect(e[0]).toContain("b/big.html");
    expect(e[0]).toContain("per-frame budget");
  });

  const walkTargets = (): Manifest["targets"] => ({
    w: { desktop: { width: 1440, height: 900, frames: [{ files: { dark: "w/d-1.html", light: "w/l-1.html" }, caption: "c" }] } },
  });
  it("walk: at the limit passes, +1 B fails naming the walk", () => {
    const ok = tree({ "w/d-1.html": sized(1000), "w/l-1.html": sized(1000) }, walkTargets());
    expect(check(ok, { walk: 2000 })).toEqual([]);
    const over = tree({ "w/d-1.html": sized(1000), "w/l-1.html": sized(1001) }, walkTargets());
    const e = check(over, { walk: 2000 });
    expect(e).toHaveLength(1);
    expect(e[0]).toContain("w/desktop");
    expect(e[0]).toContain("per-walk budget");
  });

  it("tree: at the limit passes, +1 B fails naming the tree", () => {
    const ok = tree({ "t/a.html": sized(1000), "css/ab12cd.css": "x".repeat(500) });
    expect(check(ok, { tree: 1500 })).toEqual([]);
    const over = tree({ "t/a.html": sized(1000), "css/ab12cd.css": "x".repeat(501) });
    const e = check(over, { tree: 1500 });
    expect(e).toHaveLength(1);
    expect(e[0]).toContain("frame tree");
    expect(e[0]).toContain("total budget");
  });
});

describe("check-frames integrity (E19, X3)", () => {
  it("fails a listed LFS-pointer frame, a sha-mismatched stylesheet and an unlisted asset, naming each", () => {
    const t = tree({ "i/p.html": POINTER, "css/ab12cd.css": "body{}", "i/ok.html": frame() });
    t.manifest.files["css/ab12cd.css"] = "0".repeat(64);
    write(t.dir, { "assets/zzz.png": Buffer.from([9, 9]) });
    const e = check(t);
    expect(e).toHaveLength(3);
    expect(e.some((x) => x.startsWith("i/p.html:") && /LFS pointer/.test(x))).toBe(true);
    expect(e.some((x) => x.startsWith("css/ab12cd.css:") && x.includes("sha256"))).toBe(true);
    expect(e).toContain("assets/zzz.png: file not listed in the frame manifest");
  });

  it("fails a listed file that is missing", () => {
    const t = tree({ "m.html": frame() });
    t.manifest.files["gone.html"] = sha("x");
    expect(check(t)).toEqual(["gone.html: listed in the frame manifest but missing"]);
  });

  it("ignores frames/manifest.json and .gitkeep when listing the tree", () => {
    const t = tree({ "a.html": frame() });
    write(t.dir, { "manifest.json": "{}", ".gitkeep": "" });
    expect(check(t)).toEqual([]);
  });

  it("X3: pointer files as in an unhydrated deploy fail naming each pointer", () => {
    const t = tree({ "x/desktop-dark-1.html": POINTER, "css/ab12cd.css": POINTER, "assets/ab12cd.png": POINTER });
    const e = check(t);
    expect(e).toHaveLength(3);
    for (const f of ["x/desktop-dark-1.html", "css/ab12cd.css", "assets/ab12cd.png"]) {
      expect(e.some((x) => x.startsWith(`${f}:`) && /LFS pointer/.test(x))).toBe(true);
    }
  });

  it("an unlisted pointer is reported as a pointer as well as unlisted", () => {
    const t = tree({});
    write(t.dir, { "u.html": POINTER });
    const e = check(t);
    expect(e.some((x) => x.startsWith("u.html:") && /LFS pointer/.test(x))).toBe(true);
    expect(e.some((x) => x.startsWith("u.html:") && /not listed/.test(x))).toBe(true);
  });
});

describe("check-frames CLI", () => {
  const silent = (fn: () => number): number => {
    const { log, error } = console;
    console.log = () => {};
    console.error = () => {};
    try {
      return fn();
    } finally {
      console.log = log;
      console.error = error;
    }
  };

  it("exits 0 on an absent frame tree with no manifest, and on an empty tree with an empty manifest", () => {
    const dir = mkdtempSync(join(tmpdir(), "frames-cli-"));
    expect(silent(() => main(["--dir", join(dir, "absent"), "--manifest", join(dir, "absent", "manifest.json")]))).toBe(0);
    write(dir, { "empty/manifest.json": JSON.stringify({ files: {}, targets: {} }) });
    expect(silent(() => main(["--dir", join(dir, "empty")]))).toBe(0);
  });

  it("exits non-zero on violations and on an unreadable manifest", () => {
    const t = tree({ "a.html": frame("<script>1</script>") });
    write(t.dir, { "manifest.json": JSON.stringify(t.manifest) });
    expect(silent(() => main(["--dir", t.dir]))).toBe(1);
    write(t.dir, { "manifest.json": "{not json" });
    expect(silent(() => main(["--dir", t.dir]))).toBe(1);
  });

  it("exits 0 on a clean tree with its manifest", () => {
    const t = tree({ "a.html": frame() });
    write(t.dir, { "manifest.json": JSON.stringify(t.manifest) });
    expect(silent(() => main(["--dir", t.dir]))).toBe(0);
  });
});

describe("scrubFrame output satisfies check-frames", () => {
  it("a scrubbed dirty frame has no violations", () => {
    const dirty =
      '<html><head><script>x()</script><link rel="stylesheet" href="../css/ab12cd.css"><link rel="icon" href="/f.ico"></head>' +
      '<body onload="x()"><a href="https://e.test/">l</a><button formaction="/p">b</button>' +
      '<svg><symbol id="i"><path d="M0 0"/></symbol><use href="#i"/></svg>' +
      "<p>/home/pi/x /fixtures/a /tmp/b http://localhost:18432/z [[faux:q]] 123e4567-e89b-42d3-a456-426614174000</p></body></html>";
    const html = scrubFrame(dirty, { ports: [18432], sessionIds: ["123e4567-e89b-42d3-a456-426614174000"] });
    const t = tree({ "t/desktop-dark-1.html": html, "css/ab12cd.css": "body{}" });
    expect(check(t)).toEqual([]);
  });
});
