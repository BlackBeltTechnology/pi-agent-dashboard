// @vitest-environment node
/**
 * Build output contract (tasks 3.1 / 4.2): `build:welcome` writes one SINGLE-FILE `index.html`
 * per language, `.pi/home.json`, the bundled capture runner and `version.json`, and the server's own readers accept it
 * (`readHomeMarker`, `syncWelcome`). Builds three languages once (~1 s) into a tmp dir.
 * See change: add-welcome-tutorial.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readHomeMarker } from "../../../server/src/lib/folder-home";
import { readWelcomeVersion, syncWelcome } from "../../../server/src/welcome/welcome-seed";
import { SHOT_MANIFEST_VERSION } from "../../capture/shots.manifest";
import { buildWelcome, WELCOME_LANGS } from "../build-welcome.mjs";
import { escapeInlineScript, inlineHtml } from "../inline-single-file.mjs";

let root: string;
let out: string;
let version: string;
let shotManifestVersion: number;

beforeAll(async () => {
  root = mkdtempSync(path.join(tmpdir(), "welcome-build-test-"));
  out = path.join(root, "welcome");
  const built = await buildWelcome({ outDir: out });
  version = built.version;
  shotManifestVersion = built.shotManifestVersion;
}, 120_000);

afterAll(() => rmSync(root, { recursive: true, force: true }));

const html = (lang: string) => readFileSync(path.join(out, lang, "index.html"), "utf8");

describe("build:welcome output layout", () => {
  it("writes exactly {lang}/index.html + capture/run.mjs + version.json + .pi/home.json", () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else files.push(path.relative(out, p).split(path.sep).join("/"));
      }
    };
    walk(out);
    expect(files.sort()).toEqual([".pi/home.json", "capture/run.mjs", "en/index.html", "hu/index.html", "version.json", "zh-CN/index.html"]);
    expect([...WELCOME_LANGS]).toEqual(["en", "hu", "zh-CN"]);
  });

  it("each page is self-contained: one inline module script, inline style, no external refs", () => {
    for (const lang of WELCOME_LANGS) {
      const h = html(lang);
      // The HTML shell, without the inlined script/style bodies (which may contain such strings).
      const shell = h.replace(/<script type="module">[\s\S]*<\/script>/, "<SCRIPT/>").replace(/<style>[\s\S]*<\/style>/, "<STYLE/>");
      expect(shell, lang).toContain("<SCRIPT/>");
      expect(shell, lang).toContain("<STYLE/>");
      expect(shell, lang).not.toMatch(/<script\b[^>]*\bsrc=/);
      expect(shell, lang).not.toMatch(/<link\b/);
      expect(h.match(/<script type="module">/g), `${lang} module scripts`).toHaveLength(1);
      // Vite fills these placeholders in its own generateBundle; the inliner must run after it.
      expect(h, lang).not.toContain("__VITE_PRELOAD__");
      expect(shell, lang).toContain('<div id="root">');
    }
  });

  it("per-language build bundles en + that language's catalog only", () => {
    expect(html("en")).toContain("Welcome to pi-dashboard");
    expect(html("en")).not.toContain("Üdvözöljük");
    expect(html("en")).not.toContain("欢迎使用");
    expect(html("hu")).toContain("Üdvözöljük");
    expect(html("hu")).not.toContain("欢迎使用");
    expect(html("zh-CN")).toContain("欢迎使用");
    expect(html("zh-CN")).not.toContain("Üdvözöljük");
  });

  it("version.json = <package version>+<content hash>", () => {
    const pkg = JSON.parse(readFileSync(path.join(__dirname, "..", "..", "package.json"), "utf8")) as { version: string };
    expect(version).toMatch(new RegExp(`^${pkg.version.replaceAll(".", "\\.")}\\+[0-9a-f]{12}$`));
    expect(JSON.parse(readFileSync(path.join(out, "version.json"), "utf8"))).toEqual({ version, shotManifestVersion });
  });

  it("version.json carries the shot manifest version (boot copy keeps user shots until it changes)", () => {
    expect(shotManifestVersion).toBe(SHOT_MANIFEST_VERSION);
    expect(readWelcomeVersion(out)).toEqual({ version, shotManifestVersion: SHOT_MANIFEST_VERSION });
  });

  it("the bundled capture runner is one self-contained ES module that exports the manifest version", async () => {
    const file = path.join(out, "capture", "run.mjs");
    const code = readFileSync(file, "utf8");
    // Only node built-ins are imported: Playwright is resolved at run time, from wherever the user installed it.
    const imports = [...code.matchAll(/^import .* from "([^"]+)";?$/gm)].map((m) => m[1] as string);
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.every((i) => i.startsWith("node:"))).toBe(true);
    const mod = (await import(/* @vite-ignore */ file)) as { SHOT_MANIFEST_VERSION: number };
    expect(mod.SHOT_MANIFEST_VERSION).toBe(SHOT_MANIFEST_VERSION);
  });

  it("the server accepts the marker and the shipped dir (readHomeMarker + syncWelcome)", async () => {
    const r = await readHomeMarker(out);
    expect(r).toMatchObject({ state: "ok", marker: { v: 1, entry: "{lang}/index.html", fallback: "en", showPrompt: false } });
    const target = path.join(root, "installed");
    mkdirSync(root, { recursive: true });
    expect(syncWelcome({ shippedDir: out, targetDir: target })).toMatchObject({ action: "created", version });
    expect(readWelcomeVersion(target)).toEqual({ version, shotManifestVersion });
    expect(existsSync(path.join(target, "capture", "run.mjs"))).toBe(true);
    for (const lang of WELCOME_LANGS) expect(existsSync(path.join(target, lang, "index.html"))).toBe(true);
  });

  it("is deterministic: rebuilding unchanged sources yields the same version", async () => {
    const again = await buildWelcome({ outDir: path.join(root, "again"), langs: ["en", "hu", "zh-CN"] });
    expect(again.version).toBe(version);
  }, 120_000);
});

describe("inline-single-file", () => {
  it("escapes </script and <!-- in inlined code", () => {
    expect(escapeInlineScript('a="</script>";b="<!--"')).toBe('a="<\\/script>";b="<\\!--"');
  });

  it("inlines referenced script + stylesheet and reports what it used", () => {
    const src = '<head><link rel="stylesheet" crossorigin href="./assets/a.css"></head><body><script type="module" crossorigin src="./assets/a.js"></script></body>';
    const { html: out2, used } = inlineHtml(src, (n) => ({ "assets/a.css": "b{color:red}", "assets/a.js": "run()" })[n]);
    expect(out2).toBe('<head><style>b{color:red}</style></head><body><script type="module">run()</script></body>');
    expect(used.sort()).toEqual(["assets/a.css", "assets/a.js"]);
  });

  it("does not interpret $-patterns in inlined code", () => {
    const { html: out2 } = inlineHtml('<script type="module" src="./a.js"></script>', () => "x='$&$1'");
    expect(out2).toContain("x='$&$1'");
  });
});
