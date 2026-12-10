# DOX — packages/client/src/components/remote-access

Step bodies + inline step list of the Wi-Fi / mesh / public way-in cards on Settings › Security & access › Remote access (`settings/pages/RemoteAccessPage.tsx`), over one step engine (`lib/remote-access`). The Remote access dialog, landing, wizard and connect-to-machine steps are retired. Bodies reuse the Gateway sections the Settings page composes. See change: add-remote-access-wizard; settings-hotfix.

| File | Purpose |
|------|---------|
| `StepBodies.tsx` | Bodies for provider (`ProviderBody` kind mesh/public: radio choices once by kind; no write while connected primary, blocked message → `ctx.goto("advanced")`)/install/enable/address/connect ("Turn on")/bind/accept/door. Listen on network: source check → `PUT bindHost 0.0.0.0` → `saveRun` → restart; refusal/failure leaves no key. Pairing, QR and approve live in the Devices section, not here. See change: settings-hotfix. |
| `StepList.tsx` | Inline step list of an expanded card: ✓ rows name their value and re-open in place, current step expanded, provider choices always shown. Ids `<prefix>-step-<id>` (+ `-body`, `-keep`). Replaces the removed wizard component. See change: settings-hotfix. |
| `__tests__/harness.tsx` | Test-only fetch router (`mockApi`, `baseConfig`, `reach`, `READY`) + `renderPage` (real `SettingsPanel` on `/settings/remote-access`). Specs using it mock `usePackageOperations` + `useAddonIssues`. See change: settings-hotfix. |
| `__tests__/resume.test.tsx` | Resume after restart at hook level (`useRemoteAccessIndicator` → `openRemoteAccess` request for the Wi-Fi card): TTL 119/121s, resolved-host change triggers, key always removed. Page side in `settings/__tests__/remote-access-page.test.tsx`. See change: settings-hotfix. |
| `ra-context.ts` | `StepCtx` handed to every step body (`goto("advanced"\|"wifi-trust")`, card `setError`). |
| `ra-ui.tsx` | `Callout`, `PrimaryButton`, `SmallButton`, `UnknownNote`, `REFUSED_FALLBACK`. |
