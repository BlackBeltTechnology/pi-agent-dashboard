# Tasks: fix-blackhole-plugin-session-fallback-default

## 1. Tests first (fail before the fix)

- [x] 1.1 Add a unit test asserting `DEFAULTS.sessionFallback === false` in `packages/blackhole-plugin/src/shared/__tests__/blackhole-config.test.ts` (exemplar: the existing "DEFAULTS covers every non-model managed key" test in the same file). Triple: `DEFAULTS` · read `sessionFallback` · `false`. (test-plan #E1)
- [x] 1.2 Add a render test in `packages/blackhole-plugin/src/client/__tests__/BlackholeSettings.test.tsx` (exemplar: its existing loaded-config render tests) for a config whose file omits `sessionFallback`, built with `allDefaultConfig()` and no override; the mock must report `isDefault: true` for the key so a hard-coded `value:false, isDefault:false` mock cannot pass. Triple: loaded config without the key · render `BlackholeSettings` · session tail `data-excluded="true"` and the `blackhole-default-badge-sessionFallback` state shows Default. (test-plan #E2)
- [x] 1.3 Add a render test in the same file for `sessionFallback: true` set in the file, built with `allDefaultConfig({ sessionFallback: true })`. Triple: loaded config with the key `true` · render · session tail `data-excluded="false"` and the `blackhole-default-badge-sessionFallback` state shows user-set (Changed). (test-plan #E3)
- [x] 1.4 Add an assertion that `snapshot.sessionFallback === false` next to the snapshot tests in `packages/blackhole-plugin/src/shared/__tests__/blackhole-config.test.ts` (exemplar: "the snapshot's scalar values validate against our descriptors"). Triple: vendored snapshot · read `sessionFallback` · `false`, existing snapshot tests still green. (test-plan #E4)
- [x] 1.5 Add a test in `packages/blackhole-plugin/src/client/__tests__/ChainEditor.test.tsx` (exemplar: "renders the session tail as excluded when sessionFallback is off") for an empty chain. Triple: empty chain with `sessionFallback={false}` / `{true}` · render `ChainEditor` · empty text names only the base model when excluded, and base plus session tail when included. (test-plan #E5)

## 2. Fix

- [x] 2.1 Set `DEFAULTS.sessionFallback` to `false` in `packages/blackhole-plugin/src/shared/blackhole-config.ts`.
- [x] 2.2 In `packages/blackhole-plugin/src/client/BlackholeSettings.tsx`, derive the effective `sessionFallback` from the draft value falling back to `DEFAULTS.sessionFallback`, replacing `!== false` with exactly `const sessionFallback = (draft.values.sessionFallback ?? DEFAULTS.sessionFallback) === true;`. Add a comment next to `DEFAULTS.sessionFallback` that this one value follows pi-blackhole 0.5.17+ while the file's source-version pin stays at 0.4.5.
- [x] 2.3 In `packages/blackhole-plugin/src/shared/example-config.snapshot.json`, set `sessionFallback` to `false` and update its hint line to upstream v0.5.20 wording.
- [x] 2.4 Make the `ChainEditor.tsx:443` empty-chain text conditional on the `sessionFallback` prop (base model only when excluded), and append "Off by default; opt in to use the session model as a last-resort fallback." to the `sessionFallback` help in `field-groups.ts:61`.
- [x] 2.5 Update the `packages/blackhole-plugin/src/shared/AGENTS.md` and `src/client/AGENTS.md` rows (`See change: fix-blackhole-plugin-session-fallback-default`).

## 3. Verify

- [ ] 3.1 `npx vitest run packages/blackhole-plugin` passes; `npm run build` and a server restart show the settings page's session tail excluded for a config file without the key.
