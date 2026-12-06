# Test Plan — fix-blackhole-plugin-session-fallback-default

Stage: proposal   Generated: 2026-12-05

No clarification gaps. The one delta scenario names a concrete input (file without
`sessionFallback`) and observables (value `false`, not user-set, tail excluded).

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | blackhole-plugin-settings: absent sessionFallback reports the opt-in default | EP (key absent) | L1 | automated | `DEFAULTS` from `src/shared/blackhole-config.ts` | read `DEFAULTS.sessionFallback` | `false` |
| E2 | blackhole-plugin-settings: absent sessionFallback reports the opt-in default | EP (key absent, client) | L1 | automated | settings render with a loaded config whose file omits `sessionFallback` | render `BlackholeSettings` | chain editor session tail has `data-excluded="true"`; the key shows the Default pill (not user-set) |
| E3 | blackhole-plugin-settings: explicit values survive | EP (key `true`) | L1 | automated | loaded config with `sessionFallback: true` set in the file | render `BlackholeSettings` | session tail `data-excluded="false"`; key marked user-set |
| E5 | blackhole-plugin-settings: Session-model tail reflects sessionFallback (empty chain copy) | EP (excluded / included) | L1 | automated | empty worker chain, `sessionFallback` false then true | render `ChainEditor` | empty text names only the base model when false; base plus session tail when true |
| E4 | blackhole-plugin-settings: snapshot tracks pinned upstream | EP (vendored snapshot) | L1 | automated | `src/shared/example-config.snapshot.json` | existing snapshot-validation tests + read `snapshot.sessionFallback` | `false`; the existing "snapshot's scalar values validate" and "DEFAULTS covers every non-model managed key" tests still pass |

### Error-handling

No new fault paths. Unparseable-file and write-preservation behaviour is unchanged and covered by the existing suite.
