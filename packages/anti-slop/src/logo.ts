/** Tools for the anti-slop-logo-identity skill. Entry: `src/bin/logo.ts`. */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, extname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { create, type Font } from "fontkit";
import { PNG } from "pngjs";
import { SaxesParser } from "saxes";

const USAGE = `logo.mjs: tools for the anti-slop-logo-identity skill.

  word  FONT TEXT [--wght 600] [--tracking 0] [-o out.svg]    real font outlines, one path per letter
  sheet A.svg [B.svg ...] -o sheet.png                        large/64/32/16 px, negative, blurred
  blind A.svg [B.svg ...] -d folder                           anonymous, shuffled PNGs for a reading test
  audit A.svg [B.svg ...]                                     file faults; exit code 1 on error
  overlap A.svg B.svg [...] [--limit 65]                      pairwise silhouette overlap in %; exit code 1 above the limit
`;

/** An expected failure: printed without a stack trace. */
export class CliError extends Error {
  readonly exitCode: number;
  constructor(message: string, exitCode = 1) {
    super(message);
    this.exitCode = exitCode;
  }
}

const escapeXml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const round1 = (v: number): number => Math.round(v * 10) / 10;
const stem = (f: string): string => basename(f, extname(f));

// ── word ───────────────────────────────────────────────────────────────────

interface Letter {
  char: string;
  x: number;
  advance: number;
  d: string;
}

function openFont(path: string, wght?: number): Font {
  const font = create(readFileSync(path));
  if (!("glyphForCodePoint" in font)) throw new CliError("Font collections are not supported: extract one font first.");
  const axis = font.variationAxes.wght;
  if (wght === undefined || !axis) return font;
  return font.getVariation({ wght: Math.min(axis.max, Math.max(axis.min, wght)) });
}

/** Font outlines at 1000 units per em. y grows downwards, the baseline is y=0. */
export function wordmark(fontPath: string, text: string, wght?: number, tracking = 0) {
  const font = openFont(fontPath, wght);
  const chars = [...text];
  const missing = chars.filter((c) => !font.hasGlyphForCodePoint(c.codePointAt(0) as number));
  if (missing.length) throw new CliError(`Character missing from the font: ${missing.join("")}`);
  const k = 1000 / font.unitsPerEm;
  let x = 0;
  const glyphs: Letter[] = chars.map((char) => {
    const glyph = font.glyphForCodePoint(char.codePointAt(0) as number);
    const advance = glyph.advanceWidth * k;
    const letter = { char, x: round1(x), advance: round1(advance), d: glyph.path.scale(k, -k).translate(x, 0).toSVG() };
    x += advance + tracking;
    return letter;
  });
  const width = round1(x - tracking);
  const xheight = font.xHeight * k;
  const capheight = font.capHeight * k;
  const top = Math.max(capheight, 750) + 60;
  const viewBox = [-40, -top, width + 80, top + 260].map(Math.round).join(" ");
  const paths = glyphs.map((g, i) => `<path id="g${i}" data-char="${escapeXml(g.char)}" d="${g.d}"/>`).join("");
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"><title>${escapeXml(text)}</title>${paths}</svg>\n`,
    metrics: { width, xheight, capheight, glyphs: glyphs.map(({ char, x, advance }) => ({ char, x, advance })) },
  };
}

// ── Chrome screenshots ─────────────────────────────────────────────────────

function findChrome(): string {
  const fixed = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ...[process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA]
      .filter((dir) => dir !== undefined)
      .map((dir) => join(dir, "Google", "Chrome", "Application", "chrome.exe")),
  ];
  const onPath = (process.env.PATH ?? "")
    .split(delimiter)
    .filter(Boolean)
    .flatMap((dir) => ["google-chrome", "chromium", "chrome"].map((name) => join(dir, name)));
  const found = [...fixed, ...onPath].find((p) => existsSync(p));
  if (!found) throw new CliError("Chrome or Chromium not found.");
  return found;
}

function killTree(pid: number): void {
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // The group is already gone, or (macOS, EPERM) already exiting.
  }
}

/** HTML -> PNG with headless Chrome. The process does not always exit by itself, so watch the file. */
async function shoot(html: string, out: string, width: number, height: number): Promise<void> {
  const chrome = findChrome();
  const png = resolve(out);
  rmSync(png, { force: true });
  const tmp = mkdtempSync(join(tmpdir(), "logo-"));
  try {
    const page = join(tmp, "p.html");
    writeFileSync(page, `<!doctype html><meta charset="utf-8">${html}`);
    const proc = spawn(
      chrome,
      [
        "--headless",
        "--disable-gpu",
        "--hide-scrollbars",
        "--allow-file-access-from-files",
        `--user-data-dir=${join(tmp, "u")}`,
        `--window-size=${width},${height}`,
        `--screenshot=${png}`,
        pathToFileURL(page).href,
      ],
      { stdio: "ignore", detached: process.platform !== "win32" },
    );
    let startError: Error | undefined;
    const closed = new Promise<void>((done) => {
      proc.once("error", (e) => {
        startError = e;
        done();
      });
      proc.once("exit", () => done());
    });
    let ready = false;
    try {
      for (let i = 0, last = -1; i < 120 && !ready && !startError; i++) {
        await sleep(500);
        const size = existsSync(png) ? statSync(png).size : 0;
        ready = size > 0 && size === last;
        last = size;
      }
    } finally {
      if (proc.pid !== undefined) killTree(proc.pid);
      await closed;
    }
    if (startError) throw new CliError(`Chrome did not start: ${startError.message}`);
    if (!ready) throw new CliError("The screenshot was not ready within 60 seconds.");
  } finally {
    try {
      rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // Chrome helpers can hold the profile for a moment; the OS clears its temp folder.
    }
  }
}

function img(file: string, style: string): string {
  return `<img src="${pathToFileURL(resolve(file)).href}" style="${style}">`;
}

function requireFiles(files: string[]): void {
  const missing = files.filter((f) => !existsSync(f));
  if (missing.length) throw new CliError(`File not found: ${missing.join(", ")}`);
}

async function sheet(files: string[], out: string): Promise<void> {
  const fit = "height:150px;max-width:380px;object-fit:contain";
  const rows = files.map((f) => {
    const sizes = [64, 32, 16].map((s) => `<td>${img(f, `height:${s}px;display:block`)}<small>${s}</small></td>`).join("");
    return (
      `<tr><th>${escapeXml(stem(f))}</th><td>${img(f, fit)}</td>${sizes}` +
      `<td style="background:#111">${img(f, `${fit};max-width:260px;filter:brightness(0) invert(1)`)}</td>` +
      `<td>${img(f, `${fit};max-width:260px;filter:grayscale(1) blur(5px)`)}</td></tr>`
    );
  });
  const css =
    "body{margin:0;font:13px sans-serif;background:#fff}td,th{padding:12px;border-bottom:1px solid #ccc;text-align:left}small{color:#555}";
  await shoot(`<style>${css}</style><table>${rows.join("")}</table>`, out, 1560, 185 * files.length + 10);
  console.log(out);
}

/** Neither file name nor order gives the answer away; the key stays OUTSIDE the folder. */
async function blind(files: string[], dir: string): Promise<void> {
  mkdirSync(dir, { recursive: true });
  const shuffled = [...files];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const key: Record<string, string> = {};
  for (const [i, f] of shuffled.entries()) {
    const name = `sample-${i + 1}.png`;
    const picture = img(f, "height:60vh;max-width:80vw;object-fit:contain;filter:brightness(0)");
    await shoot(
      `<body style="margin:0;background:#fff;display:grid;place-items:center;height:100vh">${picture}`,
      join(dir, name),
      900,
      420,
    );
    key[name] = f;
  }
  const folder = resolve(dir);
  const keyPath = join(dirname(folder), `${basename(folder)}-key.json`);
  writeFileSync(keyPath, JSON.stringify(key, null, 1));
  console.log(`Images: ${dir}\nKey (keep it from the tester): ${keyPath}`);
}

// ── audit ──────────────────────────────────────────────────────────────────

const FORBIDDEN = ["text", "image", "filter", "foreignObject", "script"];

export function auditSvg(src: string): { errors: string[]; warnings: string[] } {
  const tags = new Set<string>();
  let root: Record<string, string> | undefined;
  try {
    const parser = new SaxesParser({ xmlns: true });
    parser.on("error", (e) => {
      throw e;
    });
    parser.on("opentag", (tag) => {
      tags.add(tag.local);
      root ??= Object.fromEntries(Object.entries(tag.attributes).map(([name, a]) => [name, a.value]));
    });
    parser.write(src).close();
  } catch (e) {
    return { errors: [`invalid XML (${(e as Error).message})`], warnings: [] };
  }
  const errors = FORBIDDEN.filter((t) => tags.has(t)).map((t) => `forbidden element: <${t}>`);
  const warnings: string[] = [];
  if (!root?.viewBox) errors.push("no viewBox");
  if (!tags.has("title") && !root?.["aria-label"]) warnings.push("no <title> or aria-label");
  const strokes = src.match(/\sstroke="(?!none)/g)?.length ?? 0;
  if (strokes) warnings.push(`${strokes} stroke(s): convert to outlines in the final file`);
  const colours = new Set((src.match(/#[0-9a-f]{3,8}\b/gi) ?? []).map((c) => c.toLowerCase()));
  if (colours.size > 3) warnings.push(`${colours.size} colours (3 at most recommended)`);
  if (/gradient/i.test(src)) warnings.push("gradient: a single-colour version is needed too");
  return { errors, warnings };
}

function audit(files: string[]): number {
  let exitCode = 0;
  for (const f of files) {
    const { errors, warnings } = auditSvg(readFileSync(f, "utf8"));
    if (errors.length) exitCode = 1;
    console.log(
      [
        `${f}: ${errors.length ? "ERROR" : "ok"}`,
        ...errors.map((e) => `  error: ${e}`),
        ...warnings.map((w) => `  warning: ${w}`),
      ].join("\n"),
    );
  }
  return exitCode;
}

// ── overlap ────────────────────────────────────────────────────────────────

const SHOT = 512;
const MASK = 64;

/** Box-downsample the top-left 512x512 to 64x64, blur (sigma 1.5), threshold: true = drawn. */
export function toMask(png: { width: number; data: Uint8Array }): boolean[] {
  const cell = SHOT / MASK;
  let grey = new Float64Array(MASK * MASK);
  for (let y = 0; y < SHOT; y++) {
    for (let x = 0; x < SHOT; x++) {
      const value = png.data[(y * png.width + x) * 4];
      grey[Math.floor(y / cell) * MASK + Math.floor(x / cell)] += value / (cell * cell);
    }
  }
  const kernel = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((d) => Math.exp((-d * d) / (2 * 1.5 ** 2)));
  const total = kernel.reduce((a, b) => a + b);
  const clamp = (v: number) => Math.min(MASK - 1, Math.max(0, v));
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
  ]) {
    grey = grey.map((_, i) => {
      const x = i % MASK;
      const y = Math.floor(i / MASK);
      return kernel.reduce((sum, w, n) => sum + w * grey[clamp(y + (n - 4) * dy) * MASK + clamp(x + (n - 4) * dx)], 0) / total;
    });
  }
  return Array.from(grey, (v) => v < 145);
}

/** Shared area as a percentage of the combined area. */
export function overlapPercent(a: boolean[], b: boolean[]): number {
  let both = 0;
  let either = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] && b[i]) both++;
    if (a[i] || b[i]) either++;
  }
  return either ? (100 * both) / either : 0;
}

async function overlap(files: string[], limit: number): Promise<number> {
  if (files.length < 2) throw new CliError("overlap needs at least two files.");
  const tmp = mkdtempSync(join(tmpdir(), "logo-overlap-"));
  const masks: { file: string; mask: boolean[] }[] = [];
  try {
    for (const [i, file] of files.entries()) {
      const shot = join(tmp, `${i}.png`);
      const style = `width:${SHOT}px;height:${SHOT}px;display:block;object-fit:contain;filter:brightness(0)`;
      await shoot(`<body style="margin:0;background:#fff">${img(file, style)}`, shot, SHOT, SHOT);
      masks.push({ file, mask: toMask(PNG.sync.read(readFileSync(shot))) });
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  const empty = masks.filter((m) => !m.mask.includes(true)).map((m) => m.file);
  if (empty.length) throw new CliError(`Nothing drawn, or lines too thin to compare: ${empty.join(", ")}`);
  const pairs = masks
    .flatMap((a, i) => masks.slice(i + 1).map((b) => ({ a: a.file, b: b.file, value: overlapPercent(a.mask, b.mask) })))
    .sort((p, q) => q.value - p.value);
  for (const p of pairs) console.log(`${p.value.toFixed(1)}%  ${p.a} / ${p.b}${p.value > limit ? "  <- redraw" : ""}`);
  return pairs[0].value > limit ? 1 : 0;
}

// ── command line ───────────────────────────────────────────────────────────

const usageError = (message: string): CliError => new CliError(`${message}\n\n${USAGE}`, 2);

const OPTIONS = {
  word: { wght: { type: "string" }, tracking: { type: "string" }, out: { type: "string", short: "o" } },
  sheet: { out: { type: "string", short: "o" } },
  blind: { dir: { type: "string", short: "d" } },
  audit: {},
  overlap: { limit: { type: "string" } },
} as const;

function parse(command: keyof typeof OPTIONS, args: string[]) {
  // parseArgs rejects `--tracking -10`; join a negative number to its option.
  const joined: string[] = [];
  for (const arg of args) {
    if (/^-\d/.test(arg) && joined.at(-1)?.match(/^--[a-z]+$/)) joined[joined.length - 1] += `=${arg}`;
    else joined.push(arg);
  }
  try {
    const { values, positionals } = parseArgs({ args: joined, options: OPTIONS[command], allowPositionals: true });
    return { values: values as Record<string, string | undefined>, positionals };
  } catch (e) {
    throw usageError((e as Error).message);
  }
}

function numberOption(name: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (value.trim() === "" || !Number.isFinite(n)) throw usageError(`--${name} needs a number, got: ${value}`);
  return n;
}

function word([font, text, ...extra]: string[], values: Record<string, string | undefined>): void {
  if (!font || !text || extra.length) throw usageError("word needs a font and one text (quote the text).");
  requireFiles([font]);
  const { svg, metrics } = wordmark(font, text, numberOption("wght", values.wght), numberOption("tracking", values.tracking));
  writeFileSync(values.out ?? "wordmark.svg", svg);
  console.log(JSON.stringify(metrics));
}

/** Runs one command and returns the exit code. */
export async function run(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === "-h" || command === "--help" || rest.includes("--help")) {
    console.log(USAGE);
    return 0;
  }
  if (!command || !Object.hasOwn(OPTIONS, command)) throw usageError(command ? `Unknown command: ${command}` : "No command given.");
  const name = command as keyof typeof OPTIONS;
  const { values, positionals } = parse(name, rest);

  if (name === "word") {
    word(positionals, values);
    return 0;
  }

  if (!positionals.length) throw usageError(`${name} needs at least one file.`);
  requireFiles(positionals);
  switch (name) {
    case "sheet":
      if (!values.out) throw usageError("sheet needs -o.");
      await sheet(positionals, values.out);
      return 0;
    case "blind":
      if (!values.dir) throw usageError("blind needs -d.");
      await blind(positionals, values.dir);
      return 0;
    case "audit":
      return audit(positionals);
    case "overlap":
      return overlap(positionals, numberOption("limit", values.limit) ?? 65);
  }
}
