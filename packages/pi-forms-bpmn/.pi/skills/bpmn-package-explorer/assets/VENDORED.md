# Vendored assets

Every bundle below is pinned to an **exact** version — never a range — with a
content hash and licence. Two vendoring forms are used, per design decision D1.

- **Browser bundles** are the published pre-built artifacts, copied verbatim.
- **The Node pipeline** is a *single self-contained ESM module* bundled at
  vendoring time by `scripts/vendor.mjs`. It is a build output, so its **inputs**
  are recorded too, as the registry `dist.integrity` of each closure package
  (the whole tarball).

`node scripts/vendor.mjs` checks the sha256 of **every** vendored file and that
this manifest names every pinned version and every recorded hash.

**Minimum host Node version: `20.12`** — the strictest `engines.node` in the
closure, declared by `saxen` alone. (`bpmn-auto-layout` and `moddle-xml` declare
`>= 18`, `yaml` `>= 14.6`; `bpmn-moddle`, `moddle` and `min-dash` declare none.)

Regenerate with `node scripts/vendor.mjs --rebuild`; it writes the assets and
prints the new hashes without verifying. Copy them into `HASHES` and into this
file, then verify with `node scripts/vendor.mjs`. After any re-vendor, run `node scripts/fixtures.mjs`
and record the result before accepting the upgrade (upstream drift detector).

## Browser bundles (published artifacts, copied verbatim)

| package | version | licence | bundle |
|---|---|---|---|
| `bpmn-js` | 18.33.1 | bpmn.io License | `assets/bpmn-js/bpmn-navigated-viewer.production.min.js` |
| `dmn-js` | 18.2.0 | bpmn.io License | `assets/dmn-js/dmn-viewer.production.min.js` |

Accompanying stylesheets and icon fonts are copied from the same package at the
same version: `assets/bpmn-js/{diagram-js.css,bpmn.css,bpmn-font/}` and
`assets/dmn-js/{diagram-js.css,dmn-js-shared.css,dmn-js-drd.css,dmn-js-decision-table.css,dmn-js-literal-expression.css,dmn-font/}`.

The **watermark-rendering source** lives inside the two `*.production.min.js`
bundles above; the verbatim copy plus the recorded whole-file hash keep it
byte-identical to upstream (bpmn.io License requirement, and viewer spec "Watermark source is
unmodified").

## Node pipeline (self-contained bundle — INPUTS recorded)

Bundled output: `assets/lib/bpmn-pipeline.mjs` (exports `layoutProcess`,
`BpmnModdle`). Build tool: `esbuild@0.28.2`,
the repo's own `node_modules/.bin/esbuild` (`--bundle --format=esm --platform=node --target=node20.12`).

| package | version | licence | registry `dist.integrity` |
|---|---|---|---|
| `bpmn-auto-layout` | 1.3.0 | MIT | `sha512-ufjMy1MaaZxkQF7f2wY6EL6TnRMSFr/r9eBhp0QvS41UHXW77aQVt65+dn2MmVMlHdyvZyOMNYXO2qYpgX6bQA==` |
| `bpmn-moddle` | 10.4.0 | MIT | `sha512-tzNDPw+jYhu2MzE0/vjgYim2OhXiA8S9Mg5zLnaxhphqFFefygwzpftPk8QQ5DgXz1uAIGepDrKb/EB9lAM0gg==` |
| `moddle` | 8.2.1 | MIT | `sha512-20qzO/ZpMGO9j9gdQgXk9bfGxb9wA3JKnGth/21YZKODLrZE4RW/uVMIL5pTskYm34Z61DucBEPkq93qByNsBQ==` |
| `moddle-xml` | 13.0.0 | MIT | `sha512-gUXOyPiPYvq1XdYzuA/CgHVQDYHTCMjJvfmTBBRN36tEd0yp2GMVMDn1KxyqHGqYmB4EQeHZoSG6r+Pe6gOcvw==` |
| `min-dash` | 5.1.0 | MIT | `sha512-HAvN6XzmCQj+js43G9sJRRw8kj/7DvoxN7qhoIN9Xo5ZN1NMljtpyKs/NunXmw0QSWwlgZzNv6tLeEa4xaZ0tg==` |
| `saxen` | 11.2.0 | MIT | `sha512-2bG564AAJcm/3vyZC0Uhs/mACrH+4AHMaKHKAB2M5xMqomUZa27FQ7MYaQGFKVcJk/MVzSEQ34A8QZWW+eiWEw==` |

The closure parses BPMN and generic XML but carries **no DMN semantic parser**,
so DMN reference checks are structural only (XML namespace + `<decision>` count +
DRD-DI presence), never a semantic or rendering validation.

**Known loss: export warnings on the layout path.** `moddle-xml` 12.x printed
unknown-namespace export warnings with `console.warn`; 13.x returns them from
`toXML` instead. `scripts/pipeline.mjs` `serialise()` prints them, but the
`toXML` call inside the vendored `bpmn-auto-layout` keeps only `.xml`, so
`layout()` drops them silently. Surfacing them would mean patching a vendored
bundle.

### YAML parser (self-contained bundle — INPUT recorded)

Bundled output: `assets/lib/yaml.mjs` (exports `parse`, `parseDocument`,
`Document`, `stringify`). Used to parse `package.yaml` with **duplicate-key
detection** (`uniqueKeys: true` → `DUPLICATE_KEY` error) and to write it back.
Same esbuild invocation, plus a `createRequire` banner so the CJS closure's
`require('process')` resolves under ESM.

| package | version | licence | registry `dist.integrity` |
|---|---|---|---|
| `yaml` | 2.9.1 | ISC | `sha512-3NxN8+78OdzbT7C/WjGsyfPAtJaN3FNDsWxv7Y7mcDsT/oOmgW8BpyQQFFBnvZE3j9Y2Sdz1ULFLezL7Eb2yFw==` |

## Every vendored file

| file | sha256 |
|---|---|
| `assets/LICENSE.bpmn-io.txt` | `5788cf8bd61481776cee1c943595525499a1355c045e9244f92e6c8092c06770` |
| `assets/bpmn-js/bpmn-font/css/bpmn-codes.css` | `00293dc5f1c4e54b6a2becfcd13040a4845d8d46c0988105b91332d9b07f2cac` |
| `assets/bpmn-js/bpmn-font/css/bpmn-embedded.css` | `57156c34a85b34c117167308fc7968f52d2beb809359d042c277982cd7bad10b` |
| `assets/bpmn-js/bpmn-font/css/bpmn.css` | `fc426b4a5586e4b99149fa3232afc03302cb1d44cb307b7bae7e6c62e59d8016` |
| `assets/bpmn-js/bpmn-font/font/bpmn.eot` | `3c6a141e80cda5dfc973e1fffc97359af45bb0bee5f9649e0326adc115cca48d` |
| `assets/bpmn-js/bpmn-font/font/bpmn.svg` | `7ceeb3c3934d47d9c42a2848372533c367c9d651af7a8ccf23f39727f2c897f7` |
| `assets/bpmn-js/bpmn-font/font/bpmn.ttf` | `dc0ed1bbe9a4ec02aefc12d63948caa3896f61928c676bf3724ad13b3ed4a8be` |
| `assets/bpmn-js/bpmn-font/font/bpmn.woff` | `47230fa23929798dd5ec8b4a59bf23f96024804572b36c7db4888af6723d7e76` |
| `assets/bpmn-js/bpmn-font/font/bpmn.woff2` | `3cb77a7fa2461bb23b2e1af4cc70133fe1e3377ca73ff827394439b6b9335848` |
| `assets/bpmn-js/bpmn-navigated-viewer.production.min.js` | `906638724912858a3cca33ba81c6243dece74d7be136dad5685e626ada618d75` |
| `assets/bpmn-js/bpmn.css` | `a1add5dca479c779a54adda507f26796f4d61a5ae15f6cc14a1b017ff65b4015` |
| `assets/bpmn-js/diagram-js.css` | `73f990dcd6cd2ed696aa63a3c73822a97f0ea69a221d76ebe6cf24b01111df21` |
| `assets/dmn-js/diagram-js.css` | `73f990dcd6cd2ed696aa63a3c73822a97f0ea69a221d76ebe6cf24b01111df21` |
| `assets/dmn-js/dmn-font/css/dmn-codes.css` | `b5a1518d99a9d629d54b151259f47adbead889d1e1e26007e01ef1e7a230cd70` |
| `assets/dmn-js/dmn-font/css/dmn-embedded.css` | `9f35ba1852525f3964862295f1ef260aeb78f1481d316ba93ade78ea0c966670` |
| `assets/dmn-js/dmn-font/css/dmn.css` | `1555026bbb6870e10846802d7f554ee92764e98278f829c02f2f85572555f5e4` |
| `assets/dmn-js/dmn-font/font/dmn.eot` | `c1f0fd50668fccdd65d74a9ca6aa2fc34bd18a0682b825c846abb72f8ade26c3` |
| `assets/dmn-js/dmn-font/font/dmn.svg` | `4bd3a7546d27598054171a664a0717d23d2cc1dcf34f0d2ce5f28d1f712aa7fa` |
| `assets/dmn-js/dmn-font/font/dmn.ttf` | `d643dc8a9e1edf4646162dd63d176590333a6e7de07a9671d22a05bcab8f44fd` |
| `assets/dmn-js/dmn-font/font/dmn.woff` | `570559b1145053b8257fd35843ea9fda7fdf9a7bd12e55507786fbb12b3a6651` |
| `assets/dmn-js/dmn-font/font/dmn.woff2` | `1d2c61e9f4002cdbe8846a3dd2feabff276c04485a8d1e8d429cd919a6199b55` |
| `assets/dmn-js/dmn-js-decision-table.css` | `0e27c8c67b1fab81d5c360c3cd4c4d602065d1e1eab01f8f44934ab36e8a8537` |
| `assets/dmn-js/dmn-js-drd.css` | `19b3cd5a58bee9869e49a6d641ad86ce57b585a10acae78eb0e1f7855418e01b` |
| `assets/dmn-js/dmn-js-literal-expression.css` | `919489fc282661a35c975ea119c5e8a560fa1f0fd04d7b522a1dd7c896c051ae` |
| `assets/dmn-js/dmn-js-shared.css` | `a795acd75e1a6ecfb9d929883fe4193c303b2b3e9cc237a36523522212763940` |
| `assets/dmn-js/dmn-viewer.production.min.js` | `12c720525c273cead938a7678fc06e10f91c93b059ac05f4c0f56cbbbfe6a31f` |
| `assets/lib/bpmn-pipeline.mjs` | `c74773624ab9594b9d571a24cb479b66a0eb1161a4226158d7e6c328a4f457dc` |
| `assets/lib/yaml.mjs` | `54559b5c2a47cd7eccf8c7d5391caecfdaf5ab79b094c49460fe981f6515228f` |

## Licences

- **bpmn.io License** (`bpmn-js`, `dmn-js`): reproduced verbatim in
  `assets/LICENSE.bpmn-io.txt`. Grants free use; requires the bpmn.io watermark
  linking to https://bpmn.io to stay unmodified and fully visible, not visually
  overlapped.
- **MIT** (`bpmn-auto-layout`, `bpmn-moddle`, `moddle`, `moddle-xml`, `min-dash`,
  `saxen`).
- **ISC** (`yaml`).
- **Apache 2.0** — OpenForms schema contract, attributed when a form renders
  (`assets/openforms/`, populated once `add-openforms-mui-skill` ships its
  standalone IIFE build).

## Total payload

Approximately **1.7 MB** resident in `assets/` (`du -sh assets`). The bundles exist **once** on
disk; generated packages symlink the shared asset root into their render root
(viewer spec "Single-origin serving"), so no bundle is duplicated per package.

## No version ranges

Every version above is exact. There is no `^`, `~`, `*` or range specifier in
this manifest or in `scripts/vendor.mjs` `PINS`.
