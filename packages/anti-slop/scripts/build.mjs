/**
 * Build the publishable logo tool (`dist/logo.mjs`) with esbuild. Run from `prepack`.
 *
 * The npm libraries are bundled, so an installed package needs only Node. Their
 * licences require the notices to travel along: `dist/THIRD_PARTY_LICENSES.txt`
 * is generated from the packages that really ended up in the bundle.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** unicode-properties reads `data.trie` from disk under Node; its browser build has the data inlined. */
const inlineTrie = {
  name: "inline-trie",
  setup(b) {
    b.onResolve({ filter: /^#binary-trie$/ }, (args) => ({ path: join(args.resolveDir, "binaryTrie.browser.js") }));
  },
};

const { metafile } = await build({
  absWorkingDir: root,
  entryPoints: ["src/bin/logo.ts"],
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node20",
  outfile: "dist/logo.mjs",
  // Bundled CommonJS libraries call require() for Node built-ins.
  banner: { js: 'import { createRequire as __createRequire } from "node:module";\nconst require = __createRequire(import.meta.url);' },
  plugins: [inlineTrie],
  legalComments: "none",
  metafile: true,
  logLevel: "info",
});

const packages = new Map();
for (const input of Object.keys(metafile.inputs)) {
  const dir = resolve(root, input).match(/^(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/)?.[1];
  if (!dir || packages.has(dir)) continue;
  const { name, version, license, homepage } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const file = readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
  const text = file ? readFileSync(join(dir, file), "utf8").trim() : `(no licence file in the package; the licence is declared in its package.json, ${homepage ?? "no homepage given"})`;
  packages.set(dir, `${name}@${version} (${license})\n\n${text}\n`);
}
writeFileSync(join(root, "dist", "THIRD_PARTY_LICENSES.txt"), [...packages.values()].sort().join(`\n${"-".repeat(72)}\n\n`));

// Run the bundle alone in an empty folder: a library that reads its own data
// files at load time fails here instead of on a user's machine.
const alone = mkdtempSync(join(tmpdir(), "logo-bundle-"));
try {
  copyFileSync(join(root, "dist", "logo.mjs"), join(alone, "logo.mjs"));
  execFileSync(process.execPath, [join(alone, "logo.mjs"), "--help"], { stdio: ["ignore", "ignore", "inherit"] });
} finally {
  rmSync(alone, { recursive: true, force: true });
}
