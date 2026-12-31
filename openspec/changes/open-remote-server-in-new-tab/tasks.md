# Tasks

## 1. The page connects to its own server

Blocked by: none

- [x] 1.1 Write E5 (seam: `getInitialWsUrl()`) in `lib/__tests__/initial-ws-url.test.ts` and update `__tests__/server-selector.test.ts` and AE56 "via the saved server" in `device-auth-cookie.test.ts`; verify the new cases fail first
- [x] 1.2 `getInitialWsUrl()` returns the page origin and neither writes nor deletes the saved value; verify E5 passes
- [x] 1.3 Write E6 and derive the current port from the scheme (design D6); verify E6 fails before and passes after

## 2. Selecting a remote opens a new tab

Blocked by: 1

- [x] 2.1 Write E1 to E3 (seam: `ServerSelector` in a DOM test); verify they fail first
- [x] 2.2 In `ServerSelector`, activate through `openExternalUrl(routeBaseUrl(best))` inside the click handler and close the menu; verify E1 to E4 pass and X1 passes with unchanged expectations
- [x] 2.3 Remove `performServerSwitch`, `staging-socket.ts`, the `onSwitch` / `inFlightSwitchKey` / `inFlightSwitch` props, and `clearInMemoryState`, with their tests (design D5); verify `npm run lint`, `npm run quality:changed` and the Knip check pass and no reference to the removed names is left

## 3. Browser tests, docs and changelog

Blocked by: 2

- [x] 3.1 Rewrite F5 in `known-server-stale-name.spec.ts` as F1; verify it passes on the harness
- [x] 3.2 Remove F14 and AF1 to AF5 and their helpers from `runtime-plugin-remote-and-paired.spec.ts`; verify F13 passes and that each removed rule has a named L1 test (design D4)
- [ ] 3.3 Update the server selection and transactional switching sections of `docs/architecture.md`, the client `AGENTS.md` rows and `CHANGELOG.md` (new tab, possible second pairing); verify `rg "staging socket|performServerSwitch" docs packages` finds nothing stale
- [ ] 3.4 Security pass on the diff (`security-hardening`): only `http` / `https` addresses open, no opener, nothing sent to the remote; verify there are no open findings

## Workflow follow-up

- Follow-up change: retire the server-switch scenarios and the store reset methods listed in design D5.
- Manual check M1 on two machines.
- Revise `enforce-strict-csp-default` (report-lane members F14, AF1 to AF5 and `known-server-stale-name`, scenario "Cross-origin switch from a report-mode host"), depending on which change lands first.
