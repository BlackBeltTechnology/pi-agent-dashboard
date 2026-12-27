# Test Plan — upgrade-electron-45

Stage: design   Generated: 2026-12-27

Sources: the `electron-build-pipeline` "Supported macOS versions" delta, the
`electron-app-icons` spec (its script is replaced; "PWA icons updated" delta) and "Pi-branded
installer assets" requirement, and design D1,
D2, D5, D6, D7 and D9. No open gaps. The owner confirmed D1, D2 and D9 on
2026-12-27.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | electron-build-pipeline "Supported macOS versions" (pinned major at least 45), D1 | BVA on the major | L1 | automated | `devDependencies.electron`; fixtures `44.9.1`, `45.0.0`, `45.8.2`, `46.0.0` | `electron-version-pin.test.ts` with floor 45 and the expected literal | `44.9.1` rejected, the other three allowed, the pin is the literal `45.8.2`; fails on the 44.x pin |
| E2 | D5 ICNS encoder (`ic04`/`ic05` as ARGB) | EP over chunk kinds, BVA on 128-byte runs | L1 | automated | 16×16 RGBA buffer with pixel i = (R=i, G=255-i, B=7, A=200); two byte strings of different length as `ic07` and `ic08` | test imports the encoder and decodes the result with its own decoder | `icns` magic; total length = buffer size; chunk length = 8 + data; `ic04` starts with `ARGB` and decodes to planes A 256×200, R 0…255, G 255…0, B 256×7; importing writes no file |
| E3 | electron-app-icons "Platform icon variants", "Script generates all variants" and "Icon script leaves the PWA icons alone", D5 | comparison with the committed output | L1 | automated | committed `resources/icon.png`; empty temp dir | `node scripts/build-app-icons.mjs --out <tmp>` exits | exit 0; exactly the ten ICNS types with the right PNG widths; decoded `ic04`/`ic05` within a mean of 8 of 255 per channel of the committed `icon.icns`; ICO 16/32/48/64/128/256; PNGs 16/24/32/48/64/128/256/512/1024; committed icon files and both `public/icon-*.png` unchanged by SHA-256 |
| E4 | D7 `which@<2` override removed | EP (2.x and later / 1.x) | L1 | automated | committed `pnpm-lock.yaml`; fixture text with `which@1.3.1` | `pnpm-migration-contract.test.ts` lists the `which` versions | committed file has at least one entry and none below 2.0.0; the fixture fails naming `which@1.3.1` and `node_modules/.bin/which` |
| E5 | electron-build-pipeline "Pi-branded installer assets", D6: `sharp` 0.35 and `png-to-ico` 3 on the NSIS assets | regression across the bump | L1 | automated | committed `installer-assets/master.png`; empty temp dir | `node scripts/build-installer-assets.mjs --out <tmp>` exits, before and after the bump | exit 0; both ICOs hold 16/24/32/48/64/128/256; welcome BMP 154542 bytes, 164×314, 24-bit; header BMP 25818 bytes, 150×57, 24-bit; top-left pixel white, centre pixel B,G,R = 39,23,16 within 2 per channel; a second run is byte-identical |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | D2 credentials and profile survive the 44 → 45 move | state transition | — | manual-only | disposable macOS and Windows accounts; released 0.13.0 (Electron 44.9.0) created the first `server-keyring.json` entry and a server-window sign-in there | the branch's CI build is installed over it and started | runs on Electron 45; the paired dashboard connects without pairing again; the server window opens [needs a real Keychain with its approval prompt, and DPAPI; CI uses a mock keychain] |
| M2 | D9 gate before the public release | state transition | — | manual-only | fresh disposable accounts with 0.13.0 as in M1; signed installers of a draft `-rc` release | install the candidate over 0.13.0 and start it | same as M1, and 0.13.0 does not offer the draft as an update [needs the signed release build] |

---

## Covered by existing checks, no new row

| Behaviour that could change | Existing check |
|---|---|
| Native `Menu` rewrite | `tests/e2e-electron/app-menu.electron.spec.ts`, `tray-ownership.electron.spec.ts` |
| Sandboxed preloads | `preload-bridge.electron.spec.ts`, `server-windows.electron.spec.ts`, `assert-packaged-preloads.test.ts` |
| Screen capture reported as `display-capture` | `packages/electron/src/lib/__tests__/permissions.test.ts` (E72 lists it as denied); not in a CI project, so task 4.3 runs it by hand |
| Upstream macOS floor | `verify-macos-floor.mjs` on every darwin leg, `macos-floor-check.test.ts` |
| Packaging, NSIS, launch | `ci-electron.yml` legs |
| Packaged app on Ubuntu 22.04 (glibc 2.35), x64 and arm64 | the AppImage smoke step; task 4.7 enables it on the arm64 leg |
| CDP and `WebContentsView` | `embedded-browser-contract.cjs` (task 4.5, run by hand) |
| `bzip2` removed from the smoke images | `ci-smoke.yml` legs (task 5.3) |

---

## Coverage summary

- Requirements covered: both modified requirements, the icon script scenarios, D1, D2, D5, D6, D7, D8 (existing smoke), D9
- Scenarios by class: edge 5 · perf 0 · frontend 0 · error 0 · manual 2
- Scenarios by level: L1 5
- Scenarios by disposition: automated 5 · manual-only 2

## New infra needed

- none
