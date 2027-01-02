/**
 * site-sync-release.test.ts — the release sync keeps the Linux install commands
 * on the landing page usable (change: add-linux-install-methods, test-plan
 * E4–E6). `rewritePage(page, release)` is pure: no network, no file written.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error — plain .mjs script, no type declarations by design.
import { rewritePage } from "../../../../site/design-scratch/scripts/sync-release.mjs";

const REPO_URL = "https://github.com/BlackBeltTechnology/pi-agent-dashboard/releases";

/** The two command blocks as on the page, at v0.13.0. */
const page = (afterRelease = "v0.13.0") => `
<div data-rel-cmd="deb">
  <h4>Debian, Ubuntu, Mint</h4>
  <div class="codebox"><pre>f="pi-dashboard_0.13.0_$(dpkg --print-architecture).deb"
wget -O "$f" "${REPO_URL}/download/v0.13.0/$f"
sudo apt install "./$f"</pre></div>
</div><!-- /data-rel-cmd -->
<p>Since 0.13.0 this text stays.</p>
<div data-rel-cmd="appimage" data-after-release="${afterRelease}" hidden>
  <h4>Any other Linux (AppImage)</h4>
  <div class="codebox"><pre>f="PI-Dashboard-0.13.0-$(uname -m | sed 's/x86_64/x64/;s/aarch64/arm64/').AppImage"
u="${REPO_URL}/download/v0.13.0/$f"
curl -fLO "$u" || wget -O "$f" "$u"
chmod +x "$f" &amp;&amp; "./$f"</pre></div>
</div><!-- /data-rel-cmd -->
`;

const linuxFiles = (v: string) => [
  `pi-dashboard_${v}_amd64.deb`,
  `pi-dashboard_${v}_arm64.deb`,
  `PI-Dashboard-${v}-x64.AppImage`,
  `PI-Dashboard-${v}-arm64.AppImage`,
];

const release = (version: string, files = linuxFiles(version)) => ({
  tag_name: `v${version}`,
  html_url: `${REPO_URL}/tag/v${version}`,
  published_at: "2027-01-10T12:00:00Z",
  assets: files.map((name) => ({ name, size: 1, browser_download_url: `${REPO_URL}/download/v${version}/${name}` })),
});

function block(html: string, key: string) {
  const m = html.match(new RegExp(`<div data-rel-cmd="${key}"([^>]*)>([\\s\\S]*?)<!-- /data-rel-cmd -->`));
  if (!m) throw new Error(`no data-rel-cmd="${key}" block`);
  return { hidden: /\bhidden\b/.test(m[1]), text: m[2] };
}

const sync = (html: string, rel: ReturnType<typeof release>): string => rewritePage(html, rel).html;

describe("install commands follow the release", () => {
  it("E4: both blocks move to the new version and are visible", () => {
    const html = sync(page(), release("0.14.0"));
    for (const key of ["deb", "appimage"]) {
      const { hidden, text } = block(html, key);
      expect(hidden).toBe(false);
      expect(text).toContain("0.14.0");
      expect(text).toContain("/download/v0.14.0/");
      expect(text).not.toContain("0.13.0");
    }
    expect(html).toContain("Since 0.13.0 this text stays.");
  });

  it.each([
    ["missing", linuxFiles("0.14.0").filter((f) => f !== "pi-dashboard_0.14.0_arm64.deb")],
    ["renamed", linuxFiles("0.14.0").map((f) => f.replace("_arm64.deb", "_aarch64.deb"))],
  ])("E5: arm64 .deb %s → only the .deb block is hidden", (_case, files) => {
    const html = sync(page(), release("0.14.0", files));
    expect(block(html, "deb").hidden).toBe(true);
    const appimage = block(html, "appimage");
    expect(appimage.hidden).toBe(false);
    expect(appimage.text).toContain("PI-Dashboard-0.14.0-");
  });

  it("E5: a hidden block returns once its files do", () => {
    const html = sync(page(), release("0.14.0", []));
    expect(block(html, "deb").hidden).toBe(true);
    expect(block(sync(html, release("0.14.1")), "deb").hidden).toBe(false);
  });

  it("a command whose file name cannot be worked out is hidden", () => {
    const html = sync(page().replace("dpkg --print-architecture", "arch"), release("0.14.0"));
    expect(block(html, "deb").hidden).toBe(true);
  });
});

describe("AppImage commands appear only with the working AppImage", () => {
  it.each([
    ["v0.13.0", "0.13.0", true],
    ["v0.13.0", "0.13.1", false],
    ["v0.13.0", "0.14.0", false],
    ["v0.9.0", "0.10.0", false],
    ["off", "0.14.0", true],
  ])("E6: data-after-release=%s, release %s → hidden %s", (after, version, hidden) => {
    expect(block(sync(page(after), release(version)), "appimage").hidden).toBe(hidden);
  });
});

describe("site/index.html", () => {
  const real = fs.readFileSync(path.resolve(import.meta.dirname, "../../../../site/index.html"), "utf8");

  it("has command blocks the sync understands", () => {
    const html = sync(real.replace(/data-after-release="[^"]*"/, 'data-after-release="v0.13.0"'), release("99.0.0"));
    for (const key of ["deb", "appimage"]) {
      const { hidden, text } = block(html, key);
      expect(hidden).toBe(false);
      expect(text.match(/\d+\.\d+\.\d+/g)).toEqual(["99.0.0", "99.0.0"]);
    }
  });
});
