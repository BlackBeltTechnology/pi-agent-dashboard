# fix-blackhole-plugin-session-fallback-default

## Why

pi-blackhole 0.5.17 (2026-11-03) flipped `sessionFallback` from `true` to
`false` ("`sessionFallback` is opt-in"; upstream `src/core/unified-config.ts:316`
and `example-config.json:133` at v0.5.20). The installed version on this host is
0.5.20.

`packages/blackhole-plugin` still mirrors the old default:

- `src/shared/blackhole-config.ts:162` sets `DEFAULTS.sessionFallback: true`.
- `src/client/BlackholeSettings.tsx:508` reads `draft.values.sessionFallback !== false`,
  so an absent key counts as on.
- `src/shared/example-config.snapshot.json:109,119` carries the old value and hint.

So when the config file omits the key, the settings page reports the session-model
fallback as on, renders the session tail in the chain editor as included, and marks
the value as the default. Blackhole itself never falls back to the session model in
that case. The UI misstates the effective behaviour, and the user may think they
already have a last-resort fallback they lack.

Found by the `unify-context-manager` re-check (2026-12-05). It is split out
because it is a live bug independent of the planned fork.

## What Changes

- `DEFAULTS.sessionFallback` becomes `false`.
- The client derives the effective value from the shared default when the key is
  absent, instead of the hard-coded `!== false`.
- The vendored snapshot's `sessionFallback` value and hint line follow upstream
  v0.5.20 (`false`; "false by default: opt in to the session model as last-resort
  fallback"). No other snapshot keys change in this change.
- The chain editor's empty-chain text stops naming the session tail when it is
  excluded (`ChainEditor.tsx:443`, "resolves to base / session tail only"), and
  the `sessionFallback` help text (`field-groups.ts:61`) says the fallback is off
  by default.
- The `SOURCE-VERSION PIN` comments (`pi-blackhole@0.4.5` in
  `blackhole-config.ts`, `config-path.ts`) stay as they are: this change
  cherry-picks one default from 0.5.20 and says so in a comment next to it. A full
  re-sync of the mirrored surface to 0.5.20 (new keys such as `subagentMemory`,
  `cooldownMinutesTransient`, `compactionSummaryMode`) is out of scope.

## Capabilities

### Modified Capabilities
- `blackhole-plugin-settings`: an absent `sessionFallback` reads as `false`
  (the default of the supported pi-blackhole ≥0.5.17).

## Impact

- **Code:** `packages/blackhole-plugin/src/shared/blackhole-config.ts`,
  `src/client/BlackholeSettings.tsx`, `src/client/ChainEditor.tsx`,
  `src/client/field-groups.ts`, `src/shared/example-config.snapshot.json`,
  and tests.
- **Compatibility:** with pi-blackhole <0.5.17 an absent key would now be shown
  as off while the extension treats it as on. The dashboard's recommended
  version is the installed 0.5.20. Users on old versions who want the fallback
  can set the key explicitly, and the plugin writes it.
- **Data:** none. A file that sets the key keeps its value. Nothing is migrated.
- **Rollback:** revert the commit.

## Discipline Skills

None apply. The change is a one-value default correction with no auth,
untrusted input, latency budget, new endpoint or irreversible step.
`review-code` runs before commit as usual.
