/**
 * Static guard: Settings shows no info-tone notices (HelpTip or nothing).
 *
 * Flags, by file, an info notice SURFACE:
 *  - a JSX element named `*Notice` / `*Banner` / `*Callout` whose `tone`
 *    expression contains `"info"`, or
 *  - a component so named whose definition holds a `severity-info` token or an
 *    interpolated `severity-${…}` token (tone invisible to the scan).
 * Tokens outside such surfaces (pills, icons, links) are not checked.
 *
 * Scope: client `components/{settings,packages,DirectorySettings}/**` and the
 * client sources of in-repo plugins that claim a settings slot.
 *
 * See change: settings-hotfix (test-plan #I1).
 */
import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import * as url from "node:url";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const CLIENT_SRC = path.resolve(__dirname, "..");
const PACKAGES = path.resolve(CLIENT_SRC, "../..");

const NAME = "\\w*(?:Notice|Banner|Callout)";
/** Live-state notices allowed to stay info-toned ("plugin disabled"). */
const ALLOWLIST = /testId="plugin-page-disabled-notice"/;
const TONE_INFO = /\btone=(?:"info"|'info'|\{[^{}]*["'`]info["'`][^{}]*\})/;

/** Source of the opening tag starting at `start` (at `<`), brace-depth aware. */
function openingTag(text: string, start: number): string {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0 && text[i - 1] !== "=") return text.slice(start, i + 1);
  }
  return text.slice(start);
}

/** Return human-readable findings for one source text (empty = clean). */
export function findInfoNotices(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(new RegExp(`<(${NAME})\\b`, "g"))) {
    const tag = openingTag(text, m.index!);
    if (TONE_INFO.test(tag) && !ALLOWLIST.test(tag)) out.push(`<${m[1]}> with info tone`);
  }
  const defRe = new RegExp(`^(?:export\\s+)?(?:function\\s+(${NAME})\\b|const\\s+(${NAME})\\s*[=:])`, "gm");
  const defs = [...text.matchAll(defRe)];
  for (const m of defs) {
    const rest = text.slice(m.index! + m[0].length);
    const next = rest.search(/^(?:export\s+)?(?:function|const|class|interface|type)\s/m);
    const body = next < 0 ? rest : rest.slice(0, next);
    if (/severity-info|severity-\$\{/.test(body)) out.push(`${m[1] ?? m[2]} definition paints severity-info`);
  }
  return out;
}

function walk(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (["node_modules", "dist", "__tests__"].includes(e.name)) continue;
      walk(abs, out);
    } else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(abs);
  }
  return out;
}

function pluginSettingsDirs(): string[] {
  const dirs: string[] = [];
  for (const pkg of fs.readdirSync(PACKAGES)) {
    const manifest = path.join(PACKAGES, pkg, "package.json");
    if (!fs.existsSync(manifest)) continue;
    const raw = fs.readFileSync(manifest, "utf8");
    if (/"slot":\s*"settings-(?:section|page)"/.test(raw)) dirs.push(path.join(PACKAGES, pkg, "src", "client"));
  }
  return dirs;
}

describe("settings: no info-tone notices (static guard)", () => {
  describe("planted cases", () => {
    it.each([
      ['<SettingsNotice tone="info">x</SettingsNotice>'],
      ['<SettingsNotice tone={x ? "info" : "warning"}>x</SettingsNotice>'],
      ['<Banner testId="a" tone="info">x</Banner>'],
      ['<Callout tone="info" icon={i}>x</Callout>'],
      ['function InfoBanner() {\n  return <div className="bg-[var(--severity-info-bg)]" />;\n}'],
      ['function Callout({ tone }) {\n  return <div className={`bg-[var(--severity-${tone}-bg)]`} />;\n}'],
      ['const SetupNotice = () => <div className="bg-[var(--severity-info-bg)]" />;'],
    ])("fails: %s", (src) => {
      expect(findInfoNotices(src).length).toBeGreaterThan(0);
    });

    it.each([
      ['<SettingsNotice tone="warning">x</SettingsNotice>'],
      ['<SettingsNotice tone="info" testId="plugin-page-disabled-notice">x</SettingsNotice>'],
      ['<SettingsNotice tone="error" actions={<a onClick={() => y()}>a</a>}>x</SettingsNotice>'],
      ['<SettingsStatusPill tone="info">1 of 3</SettingsStatusPill>'],
      ['export const LINK_FG = "text-[var(--severity-info-fg)]";'],
      ['const PILL_INFO = "bg-[var(--severity-info-bg)]";\nfunction Row() { return <span className={PILL_INFO} />; }'],
    ])("passes: %s", (src) => {
      expect(findInfoNotices(src)).toEqual([]);
    });
  });

  it("scanned tree has no info notice surface", () => {
    const files = [
      ...["settings", "packages", "DirectorySettings"].flatMap((d) => walk(path.join(CLIENT_SRC, "components", d))),
      ...pluginSettingsDirs().flatMap((d) => walk(d)),
    ];
    expect(files.length).toBeGreaterThan(20);
    const offenders = files.flatMap((abs) =>
      findInfoNotices(fs.readFileSync(abs, "utf8")).map((f) => `${path.relative(PACKAGES, abs)}: ${f}`),
    );
    expect(offenders).toEqual([]);
  });
});
