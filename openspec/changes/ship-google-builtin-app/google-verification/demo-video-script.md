# Demo video scripts — as submitted (unlisted YouTube, English)

Supersedes the archived kit script (other project names, `drive.readonly`/`drive` shots). One video per project.

Google requires: the consent screen with app name, the **client id visible in the address bar**, and every requested scope used in the app. Use a demo Google account that is a **test user** on the project (Audience → Test users) and a demo mailbox — no real personal data. 1080p, zoom the address bar when the client id is shown.

## Recording setup (local, never committed)

Built-in constants stay `null` in the repo until approval (design D2). For recording only, in a scratch checkout:

```ts
// packages/google-plugin/src/shared/default-clients.ts — LOCAL RECORDING ONLY, do not commit
export const BUILT_IN: BuiltInClients = {
  local:  { clientId: "741132674179-fchf7malejir5kreva29iiso5fol2hn0.apps.googleusercontent.com", clientSecret: "<from ~/.pi/dashboard/google-builtin/local.json>" },
  remote: { clientId: "704961524743-2qb1545ru4uog4fjhj42tdq1fs24v52l.apps.googleusercontent.com", clientSecret: "<from ~/.pi/dashboard/google-builtin/remote.json>" },
};
```

Restart the server (`npx tsx .pi/skills/implement/scripts/restart-server.ts`). Remove the edit after recording.

## Video 1 — `pi-dashboard-dev-app` (Desktop client, ~6 min)

| # | Shot | Narration |
|---|---|---|
| 1 | https://pi-dashboard.dev/ — scroll to the Google / Limited Use block, open Privacy policy | "pi-dashboard is self-hosted. Homepage and privacy policy." |
| 2 | Dashboard → Settings → Google accounts → Connect a Google account | "Users connect Google accounts in Settings." |
| 3 | Connect dialog: sign-in "pi-dashboard.dev", tick Gmail + Calendar + Drive + Docs + Sheets + Slides + Tasks + Contacts at Read → in-app disclosure → **I agree and connect** | "Before connecting we disclose what is accessed, where it is stored, and that content goes only to the user's AI provider." |
| 4 | Google consent: app name pi-dashboard, logo, scopes; **zoom address bar `client_id=741132674179-…`** | "Consent for project pi-dashboard-dev-app; client id visible." |
| 5 | Back in the dashboard, account card listed | "Loopback redirect; the token stays on this dashboard." |
| 6 | Agent: "Find the latest invoice email and summarise it" → `gmail_search`, `gmail_get` | "gmail.readonly: search and read." |
| 7 | "Save its PDF attachment to the project" → `gmail_attachments` | "gmail.readonly: attachments." |
| 8 | Raise Gmail to Draft → re-consent (address bar) → "Draft a reply" → confirm → draft; send with confirm | "gmail.compose: drafts and sending, always confirmed." |
| 9 | Raise to Send/organise → re-consent → "archive it and label it Paid" → confirm | "gmail.modify." |
| 10 | Enable Manage filters → re-consent → create a filter → confirm | "gmail.settings.basic." |
| 11 | `gcal_events` "what's on tomorrow"; raise to write → `gcal_event_create` confirm (guests not emailed) | "calendar.readonly / calendar.events." |
| 12 | Drive "Files the agent creates": `gdrive_upload` a workspace file (confirm), `gdrive_search` finds it | "drive.file — only files the app creates." |
| 13 | Docs: `gdocs_get` by URL; write → `gdocs_append_text` confirm | "documents(.readonly)." |
| 14 | Sheets: `gsheets_read`; write → `gsheets_append` confirm | "spreadsheets(.readonly)." |
| 15 | Slides: `gslides_get`; write → `gslides_add_slide` confirm | "presentations(.readonly)." |
| 16 | Tasks: `gtasks_list`, `gtasks_create` confirm | "tasks(.readonly)." |
| 17 | Contacts: `gcontacts_search`, `gcontacts_create` confirm | "contacts(.readonly)." |
| 18 | Account card → Disconnect → tick "Also remove access at Google" → confirm | "Disconnect deletes tokens locally and, optionally, revokes access at Google." |

## Video 2 — `pi-dashboard-dev-remote` (Web client, ~4 min)

Dashboard reachable on a public HTTPS address (e.g. zrok tunnel), browser on another device.

| # | Shot | Narration |
|---|---|---|
| 1 | Homepage + privacy link | as video 1 |
| 2 | Remote browser → dashboard → Settings → Google accounts → Connect; Calendar + Drive + Docs + Sheets + Slides + Tasks + Contacts (Gmail is not offered on this path) → disclosure → agree | "From a remote browser the dashboard uses the pi-dashboard.dev return page." |
| 3 | Consent: **zoom address bar `client_id=704961524743-…`**, redirect_uri `https://pi-dashboard.dev/oauth/return.html` | "Consent for project pi-dashboard-dev-remote." |
| 4 | Return page asks to confirm the dashboard address → continue → account listed | "The static return page only hands the one-time code back to the user's dashboard; it stores nothing." |
| 5–11 | Same as video 1 shots 11–17 | per scope |
| 12 | Disconnect | as video 1 |

## Checklist before upload

- [ ] Every scope listed in Data access appears in a shot.
- [ ] App name and logo on consent match Branding.
- [ ] No real personal data visible.
- [ ] Video set to **Unlisted**; link pasted into the Verification centre form.
- [ ] Local `BUILT_IN` edit reverted.
