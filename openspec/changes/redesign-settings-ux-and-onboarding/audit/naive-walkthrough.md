# Naive first-time-user walkthrough — pi dashboard (localhost:8300)

Auditor role: a first-time user who has never seen the app, with no code or docs. Only the browser was used.
Viewports: 1440×900 desktop, then 390×844 phone. Screenshots are in `audit/screens/`.

---

## 1. First-run story (step by step)

1. **Landing (00-landing.png).** The first thing on screen is a modal I didn't ask for: **"How much should the chat view show?"** (Simple / Standard / Show everything). I have no chat yet, so I can't judge "chain-of-thought" vs "tool calls". I clicked *Continue* with Standard.
   - **The same modal came back after I authorized the browser (06-after-auth.png).** My first answer wasn't kept.
2. **Behind the modal there are three alarms at once:**
   - An orange banner: **"This browser is not authorized for local control. Run this on the machine the dashboard runs on: `pi-dashboard open`"**, with the buttons *Copy command* and *Settings → Servers*.
   - The header shows a red crossed-out icon with **"Local Offline"**, even though the page is clearly loaded and talking to something.
   - A "1" update badge.
   As a newcomer I read this as "the app is broken". I *am* on the machine it runs on. Why isn't localhost trusted? Later, Settings ▸ Security says **"Localhost is always open."** That directly contradicts this banner.
3. **Welcome checklist (01-welcome.png).** It says "Welcome to pi-dashboard — Three quick steps", but only step 1 has a title. Steps 2 and 3 show only a lock and **"Needs a model provider" / "Needs a project folder"**. I can't see what those steps *are*.
4. **Clicked "Connect a provider" while unauthorized (02/03).** The welcome card jumped to the top. A thin full-width bar said **"Loading settings…"** and then, in red, **"Failed to load settings"** (03-providers-modal.png). It gave no explanation and no retry. *Settings → Servers* in the banner did the same thing (05). **Dead end. Without help I could not continue.** I would have had to run a CLI command. In the audit the harness supplied a one-time proof link.
5. **After authorizing**, "Connect a provider" did not open a guided step. It dropped me into the full **Settings ▸ Providers** page (10-providers.png). That page has 25+ rail items plus "API Proxy", "Preferred Models", "Model Aliases", "Second Port" and "API KEYS", all on the first page I ever see.
   - The blue box **"Showing built-in providers only. No provider catalogue has arrived from a pi session yet, so providers added by extensions and environment-variable hints are not listed."** is meaningless to me.
6. **Add provider (11/12).** The picker has good search. But typing **"anthropic api"** returns only "Custom endpoint…", because the search doesn't match the "(API Key)" part of the label. The footer says "↑↓ navigate · Enter select", but ArrowDown didn't move the highlight. Enter picked **Anthropic (Claude Pro/Max) OAuth**, which I didn't want ("A browser window will open…").
7. **Anthropic (API Key) form (13).** The *Advanced* section is **expanded by default** and shows a big "Extra variables" textarea that says "Values are stored in auth.json". It's jargon, and it's the biggest thing in the dialog. The "Sign in with" dropdown also offers "Workload identity federation".
8. **I entered the fake key `sk-test-FAKE-0000` and clicked Add provider (14).** The provider was added **without any validation or "test connection"**. The checklist immediately ticked **"Credentials configured"**. The counter changed from "52 available" to "50 available" after I added one provider. Right below, the API Proxy section says **"API KEYS — No API keys yet."** I had *just* added an API key, so that's confusing (it means proxy keys, but the label doesn't say so).
9. **Step 2, "Create your first project" (15).** It's prefilled with `my-first-project` and says **"Creates a folder with this name in your Projects folder."** Which Projects folder? The path isn't shown. I chose **"Use an existing folder…"**.
10. **Add folders dialog (16/17).** Its default location is a random temp HOME. Typing `/tmp/` works, and the list is nice. The **"Trust ☑ Also trust this folder in pi"** box is **pre-checked**: "Lets every project extension and MCP server in this folder and below … start with pi". Trusting `/tmp` by default is a bad default, so I unchecked it.
11. **Folder card appears (19).** It immediately shows a warning I didn't trigger: **"Init hook needs your trust before it can run — Review & trust"**. Clicking it opens **"Run worktree-init hook?"**, whose body reads **"gate: false / command: true"** (20). That is pure gibberish to me. The "Also trust this folder in pi" box was **checked again** even though I had unchecked it a minute earlier. I cancelled. The warning stays on the card forever.
12. **Start session (21/22).** It worked after about 8 s, with only a skeleton saying "Starting new session…".
13. **First message "hello" (23).** The reply was a raw JSON blob: **`401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"},…}`** with a Retry button. Nothing told me to fix the key in Settings ▸ Providers. Meanwhile the welcome panel said **"3 of 3 done"** with all green ticks. The session card said "Failed", and after a page reload it said **"Idle"**, so the error state isn't kept.

**Net:** I could reach a chat box, but only with outside help (the authorization link). Along the way I passed 4 security prompts I half-understood, and I ended with a broken key that the product called "done".

---

## 2. Security / permission prompts I met

| # | Prompt (verbatim) | Where | Understood why? | What I answered |
|---|---|---|---|---|
| 1 | "This browser is not authorized for local control. Run this on the machine the dashboard runs on: `pi-dashboard open`" | Top banner on first load | **No.** I'm on localhost, and Security later says "Localhost is always open". The only fix is a terminal. | Stuck. Got a proof link from the harness. |
| 2 | Losing the cookie re-locks the user (browser session reset → banner returns, Settings fails) | Any time | No. Nothing says "your authorization expired". | Needed a new link. |
| 3 | "Trust ☑ Also trust this folder in pi — Lets every project extension and MCP server in this folder and below, including ones added later, start with pi. This is wider than approving one hook script." | Add folders dialog, **pre-checked** | Partly. "wider than approving one hook script" assumes I know what a hook script is. | Unchecked it. |
| 4 | "Init hook needs your trust before it can run" → "Run worktree-init hook? … gate: false command: true … This executes repo-provided code on your machine. Choose how long to trust it." [Cancel] [Trust until dashboard restarts] [Always trust] | Folder card, appeared on its own for `/tmp` (not a repo) | **No.** I never asked for an init hook. "gate: false / command: true" means nothing to me. | Cancel. The warning stays. |
| 5 | "MCP untrusted" pill on the folder card | Folder card | No. Is something wrong? | Ignored. |
| 6 | Settings ▸ Server ▸ "Enable Gateway — Expose the dashboard through a public tunnel" is **ON**, while the Gateway page says "Not connected" | Settings | Scary. Is my dashboard public? | Didn't touch it. |
| 7 | Access ▸ "Stop asking for a while (YOLO)" / Directory Settings ▸ "Stop asking in this folder (YOLO)…" | Settings / folder | The joke name hides a security bypass. | Didn't touch it. |

---

## 3. Settings — per-page table

There is **no global settings search**. Only *pi settings*, *Skills*, *Themes* and *Instructions* have their own local filter boxes.
The rail has **25 top-level items plus 21 plugin pages (46 total)**, in groups MODELS / PI / DASHBOARD / NETWORK / SERVICES / ADD-ONS / (resources: OpenSpec, Skills, Agents, Extensions, Prompts, Themes, Skill Atlas, Developer, Instructions). The last block has **no group header**, which makes it look like part of ADD-ONS.

Problems that apply to many pages:
- **Two rail items are highlighted at once.** The previous page keeps a grey background while the new one gets the blue bar (e.g. Remote Servers + Gateway, General + Server, Access + Vault).
- **Content width differs between pages.** Most pages use a ~740 px column and leave ~400 px empty on the right. Skills and Instructions use the full width.
- **Save model differs between pages.** Most fields autosave silently (no "Saved" indicator). Self-Improvement Memory has an explicit **Save** button. The Instructions editor has **Save/Discard** + "✓ Saved". The pi settings JSON editor has no visible Save button.
- **Settings is slow to open.** "Loading settings…" takes 3–10 s on every open. It always opens on General, not on the last page I used.
- **The Settings overlay flaps on its own (bug).** Repro: Settings ▸ pi settings ▸ JSON tab, press Ctrl+Home, then type "zz" without the editor focused. After that the overlay cycles `/settings` ↔ "Loading settings…" `/settings/general` about every 8 s and eventually closes to `/`. Server status stays "connected". Navigating to `/settings/providers` fails with `net::ERR_ABORTED`. Only closing the tab fixed it.
- **Status dots in the rail** (green dot by "Model roles", hidden "loaded" label on plugin items) are never explained.

| # | group | page | my guess | right? | confusing words (verbatim) | visual issues | score | screenshot |
|---|---|---|---|---|---|---|---|---|
| 1 | MODELS | Providers | Add my API key / login | yes, but buried | "No provider catalogue has arrived from a pi session yet"; "API Proxy"; "Preferred Models (ordered fallback — first available entry; supersedes Default Model)"; "Second Port (optional — for clients that hardcode /v1 path-prefix-less base URLs)"; "API KEYS · No API keys yet" right under my just-added key | Proxy config (power-user) on the same page as first-run provider setup; "Remove" button looks disabled; no key test | 2 | 30-providers.png, 11-, 13-, 14- |
| 2 | MODELS | Model roles | Choose default model | partly | "@planning @coding @compact @fast @vision @research @naming"; "global role → model assignments"; "+ Save current as preset"; breadcrumb "← Plugins" on a MODELS page | orange "No model assigned" ×7 is a wall of warnings; no plain "default model" here | 2 | 31-model-roles.png |
| 3 | PI | pi settings | Settings for "pi"… whatever that is | unsure | "pi's own global settings file (~/.pi/agent/settings.json)"; raw keys under every label (`hideThinkingBlock`, `thinkingBudgets.minimal`, `codemode.inlineBudget`); "Codemode mode", "Tree filter", "Double Escape action", "Default project trust" | Good: Form/JSON toggle, filter box, "Set or changed only", category chips. Bad: "Default model — Open Default model" (a third default-model place); JSON tab = short fixed-height editor (~300 px) with a big empty area below, absolute home paths, no visible Save/validation | 3 | 32-pi-settings.png, 32b-pi-settings-json.png |
| 4 | DASHBOARD | General | Theme, language, basics | partly | "PWA Display Name"; "Reserve process line at idle"; "Custom event groups … ~/.pi/dashboard/custom-event-groups.json … om.* memory telemetry ships hidden" (the same sentence **repeated 7×**); "Session card sections … PLUGIN SECTIONS KB / STATUS / FLOWS / MEMORY" | **54 toggles**, ~4000 px tall wall of switches; bold vs regular labels mixed ("Language" bold, "PWA Display Name" regular); "Pi runtime" box at the top without a heading; **no theme here** (theme lives only in the header "Appearance" popover) | 1 | 33-general.png, 33b-general-cards.png |
| 5 | DASHBOARD | Server | Ports / restart | yes | "Pi Gateway Port … Currently serving bridges on a local socket: /tmp/…/gateway-9300.sock"; "Watchdog … zrok edge returning 502"; "Server heap ceiling MB … event-store byte budget … major-GC count"; "Max WebSocket buffer bytes" | **Shows HTTP Port 8000 while I'm on :8300.** Gateway port 9999 vs socket 9300; "Enable Gateway — Expose the dashboard through a public tunnel" **ON** (duplicates the Gateway page) | 2 | 34-server.png |
| 6 | DASHBOARD | Sessions | Session list behaviour | yes | "+Session Strategy Headless / Tmux"; "Reattach Placement"; "Put completed session first … (active, resp. ended)"; "ask_user prompt timeouts"; "Settings → Roles" (the rail calls it "Model roles") | "Default model: no model / off" contradicts the chat, which used claude-opus-5-5 | 3 | 35-sessions.png |
| 7 | NETWORK | Remote Servers | Connect other machines | yes | — | Clean: "Scan network", "Add server manually" | 4 | 36-remote-servers.png |
| 8 | NETWORK | Gateway | Remote access / tunnel | yes | "zrok / ngrok / tailscale / zerotier"; "Public funnel · internet"; "Reserved URL name … zrok namespace"; "PROVIDERS … Checking…" then "PROVIDER" | Placeholder "robson-home-mac" looks like someone else's machine; "Not connected" while Server says Gateway enabled; "Devices on this network" toggle duplicated on Security | 3 | 37-gateway.png |
| 9 | NETWORK | Security | Passwords / who can log in | partly | "**Localhost is always open.**" (contradicts banner #1); "Bypass URL Prefixes"; "Trust whole networks · Legacy"; "Allowed hostnames … DNS-rebinding … Host header"; "Currently admitted (derived; edit at the source)" | Placeholders look like real values ("octocat", "/webhooks/"); very long | 2 | 38-security.png |
| 10 | NETWORK | Access | Who has access | unsure | "Stop asking for a while (YOLO)"; "PROVISIONING REQUESTS"; "grant stores"; "Pi trust from the dashboard … defaultProjectTrust" | Mixes the prompt log, a bypass switch and the grants list on one page | 2 | 39-access.png |
| 11 | NETWORK | Vault | Password manager? | partly | "Account / Variable / Project grant / Session env"; "Expose it as a variable" | Second place for API keys (vs Providers), and nothing explains which one to use; blank for ~3 s before rendering | 3 | 40-vault.png |
| 12 | SERVICES | All services | Background services | unsure | "Shared services such as document converters that dashboard add-ons use"; "pi-dashboard service add <id>"; "Clean up leftovers" | Empty state only | 3 | 41-all-services.png |
| 13 | SERVICES | Runtimes | Node/Python versions? | no | "The dashboard reports virtual machines and never starts or stops them" | Stuck on "Detecting runtimes…" | 2 | 42-runtimes.png |
| 14 | ADD-ONS | Add-ons (badge 6) | Install plugins | yes | Good glossary: "Extension / Skill / Dashboard plugin / Package / bridge". But Add-ons vs Plugins vs Extensions vs Skills vs Skill Atlas are 5 rail entries for one concept | Badge "6 add-on issues" with no visible explanation of the issues at the top | 3 | 43-add-ons.png |
| 15 | ADD-ONS | Plugins (21) | Enable/disable plugins | yes | "agent-teams · workspace"; "requires pi extension @ricoyudog/pi-goal-hermes"; **"Fixture Trusted Policy (test)"** shown to users | ~2300 px list of identical rows; test fixtures leak into production UI | 2 | 44-plugins.png, 45-plugin-pages-expanded.png |
| 16 | ADD-ONS › plugin | Apple Tools | Apple integration | yes | "iMCP"; "Needs mcp-client" | — | 3 | (text only) |
| 17 | plugin | Automations | Scheduled jobs | yes | "Default run visibility … off the board"; "<repo>/.pi/automation/" | — | 3 | (text only) |
| 18 | plugin | Blackhole | ??? | no | "unified algorithmic compaction plus observational memory"; "Needs setup" | Name says nothing | 1 | (text only) |
| 19 | plugin | Chat Gateway | Chat UI? | no — it's a Discord bot | "Drive dashboard sessions from Discord"; "Bot token" | Name collides with NETWORK ▸ Gateway | 2 | (text only) |
| 20 | plugin | context-mode Settings | ??? | no | "context-mode extension"; "File: …/.pi/context-mode/settings.json · not yet created" | Lowercase title, "Needs setup" | 1 | (text only) |
| 21 | plugin | Cost | Spending limits | partly | "Seats"; "GLM Coding Lite" | — | 3 | (text only) |
| 22 | plugin | Decision models | ??? | no | "system-one"; "Answers stay advisory until you measure a backend with Test and save it as enforce"; "hosted · jev → fast" | Raw file path shown | 1 | (text only) |
| 23 | plugin | Demo Plugin (fixture) | — | — | "fixture" | **Test fixture visible to end users**, empty page with only an Enabled toggle | 1 | 62-plugin-demo-fixture.png |
| 24 | plugin | Flows | Workflows | partly | "flow_agents / flow_write and the manage-flows skill" | — | 2 | (text only) |
| 25 | plugin | Gmail | Gmail | yes | "Gmail accounts are now managed under Settings → Google accounts" | A dead page that only links elsewhere | 2 | (text only) |
| 26 | plugin | Goal | Goals | unsure | "@ricoyudog/pi-goal-hermes"; "judge model, and turn budget" | "Needs setup" | 2 | (text only) |
| 27 | plugin | Google accounts | Google login | yes | — | Clear | 4 | (text only) |
| 28 | plugin | Grammar & Spelling | Spellcheck | yes | "Redline (inline)" | "Model: no model" means it silently doesn't work | 3 | (text only) |
| 29 | plugin | Hermes Memory | ??? | no | "pi-hermes-memory extension"; 14 toggles + 29 inputs for an uninstalled extension | Wall of fields for something that "Needs setup" | 1 | 61-plugin-hermes.png |
| 30 | plugin | MCP Client | MCP servers | partly (I know MCP) | "Servers are shared by every pi session on this computer" | — | 3 | (text only) |
| 31 | plugin | OBS Studio | Streaming | yes | "pi-obs provision" | — | 3 | (text only) |
| 32 | plugin | Provider Quota | Usage limits | yes | "Quota checks call undocumented provider endpoints that may break the provider's terms" | 11 toggles | 3 | (text only) |
| 33 | plugin | Roles ↗ Models | (duplicate of Model roles) | — | "↗ Models" | Same page reachable from two places | 2 | (text only) |
| 34 | plugin | Self-Improvement Memory | ??? | no | "GLOBAL HARNESS PATHS (RELATIVE TO THE AGENT DIR)"; "Delivery budget per scope (bytes)"; "Observation window" | Its own Save button (inconsistent) | 1 | 60-plugin-self-improvement.png |
| 35 | plugin | Skill Atlas ↗ Resources | (duplicate) | — | — | Listed twice in the rail | 2 | 52-skill-atlas.png |
| 36 | plugin | Subagent Inspector | ??? | partly | "The bundled Explore agent uses @fast" | "Needs setup" | 2 | (text only) |
| 37 | (no header) | OpenSpec | ??? | no | "openspec list / openspec status"; "mtime"; "Jitter"; "/opsx: workflow buttons"; "ff · verify · sync · bulk-archive · onboard" | Disabled toggle with all its settings still shown (greyed) | 1 | 46-openspec.png |
| 38 | (no header) | Skills | Skills list | yes | "◇ global"; "references / same package / shares a tool" | Full-width card grid (unlike other pages); absolute paths under every card | 3 | 47-skills.png |
| 39 | (no header) | Agents | Agents | unsure | "No agent resources." | Empty | 2 | 48-agents.png |
| 40 | (no header) | Extensions | Extensions | partly | "bridge"; absolute path `…/packages/extension/src/bridge.ts` | Shows a source file path | 2 | 49-extensions.png |
| 41 | (no header) | Prompts | Prompt library | unsure | "No prompt resources." | Empty | 2 | 50-prompts.png |
| 42 | (no header) | Themes | **Dark/light theme** | **no** | "Filter 0 theme…", "No theme resources." | The dashboard theme is NOT here. It's in the header ◐ "Appearance" popover | 1 | 51-themes.png |
| 43 | (no header) | Skill Atlas | Map of skills | yes | "Most connected" | Duplicate of #35 | 3 | 52-skill-atlas.png |
| 44 | (no header) | Developer | Dev options | yes | "Dev Build on Reload"; "keeper-<id>.log"; "Show plugin internals … UI slots" | 17 toggles; this shouldn't be in front of normal users | 2 | 53-developer.png |
| 45 | (no header) | Instructions | System prompt / AGENTS.md | partly | "GLOBAL — No markdown files — Select a file to edit" | Dead end: no way to **create** a global instructions file | 1 | 54-instructions.png |

Settings I expected and whether I found them:
- Theme: **not in Settings**, only the header popover.
- Default model: in **four** places that disagree (pi settings "Default model", Sessions "Default model: no model", Providers ▸ API Proxy "Default Model", Model roles).
- Remote access: split across Server ("Enable Gateway"), Gateway, Security, Access and the header Server menu ("Remote access — network status unknown").
- Settings search: **none.**

---

## 4. Settings outside the main Settings panel

### Folder settings (⋮/gear "Folder actions" → "Directory Settings") — 70/71/72/73
- The **Folder actions** menu is long (Group sessions by, Workspace, Unpin, Remove from sidebar, Directory Settings, Project setup… 4/5, Start team, New automation, New goal, Skill Atlas, MAINTENANCE…). **It's cut off at the bottom of the viewport.** The "MAINTENANCE" header shows with no items visible.
- **Directory Settings** is a *different* modal from Settings: a different header ("Directory Settings /private/tmp"), different rail groups (DIRECTORY / RESOURCES), and a permanent dashed bar "Stop asking in this folder (YOLO)…" across the top. **The modal changes size and position between sub-pages** (Add-ons is short and starts mid-screen, Session cards is full height).
- *Add-ons in this folder* uses an equation UI "0 from Global + 2 files added − 0 turned off = Sessions here load 0 add-ons + 2 own files". It's clever, but I had to read it three times. Skills count is 5 here vs 4 globally, with no explanation.
- The double-highlight rail bug happens here too (Add-ons + Session cards both lit).
- Score: **2**.

### Session-card settings — 33b / 72 / 74
- There are **three entry points** to the same thing: Settings ▸ General ▸ "Session card sections" (global, ~30 plain toggles, each saying "No folder overrides"); Directory Settings ▸ Session cards; and the card ⋮ menu ▸ "Card sections…".
- The **folder version is much better**: tri-state "Global (Show) / Show / Hide", plus a **LIVE PREVIEW** card on the right. The global version has neither, just a column of ~30 toggles labelled in ALL CAPS jargon ("OPENSPEC", "KB", "STATUS", "Agent Teams pill", "Self-Improvement Memory pill", "AI Team pill").
- Score: global **1**, folder **3**.

### Editors
- **pi settings ▸ JSON (32b):** CodeMirror-style, line numbers, syntax colours, mono font. But it's a **short fixed-height box (~300 px) with a lot of empty space below**. Long absolute paths wrap. There's **no visible Save button, no dirty marker, and no validation message**. I couldn't even work out how to focus it, and keystrokes went to the page instead (that's what triggered the flapping bug above). The note "Saving reloads running sessions…" refers to a Save I couldn't find. Score **2**.
- **Directory ▸ Instructions (73):** good. A file tree with a filter, a full-height editor with line numbers and markdown highlighting, "loaded mtime …", a clear **Discard / Save** with a "✓ Saved" state. But for `/tmp` the tree lists *every* markdown file found under /tmp recursively (random other projects' specs), which is noisy and a bit alarming. Score **3**.
- **Global Instructions (54):** "No markdown files · Select a file to edit", and no "Create AGENTS.md" button. Score **1**.
- **Self-Improvement Memory** has a plain form with its own Save, and **Providers ▸ Extra variables** is a raw textarea. These are four different editing/saving patterns across settings.

### Other
- **Appearance popover (75):** Mode Light/System/Dark plus 9 palettes. It's clear and pleasant (4), but it's the only theme control and Settings doesn't link to it.
- **Header "Local" server menu (04):** "Local [Local]" (the word appears twice), "identity not advertised · This dashboard", "Remote access — network status unknown", "Install app".

---

## 5. Phone pass (390×844)

- **Landing (80):** a top "Install PI Dashboard for quick access [Install] ✕" banner. The sidebar fills the screen. **The Welcome / 3-step checklist is not visible at all on phone.** A new phone user gets no onboarding.
- Folder card tiles stack vertically (Automations / Goals / Knowledge base / MCP each full width). The card is very tall before you reach "New Session".
- **Settings (81/82):** the rail becomes a **horizontal tab strip of 46 items with no group labels**. Only "Providers · Model roles · pi settings" fit on screen. **The strip does not scroll to the active tab** (on General and Security the active item is off-screen), so I couldn't tell which page I was on.
- Settings took about 7 s to appear on phone, and the first tap on the gear did nothing visible.
- Content reflows acceptably. The text is small but readable. The "Restart" button sits prominently in the header on every page (a risky button to keep one tap away).
- Placeholders in Security ("octocat", "user@example.com", "/webhooks/") look like real data on a small screen.

---

## 6. Expected but missing

1. A search box for all of Settings.
2. A "Test connection / verify key" step after adding a provider, and a useful error that links to Providers when the key is wrong.
3. A guided first-run wizard (provider → folder → session) that stays in one place instead of throwing me into full Settings.
4. A "you're on localhost, click to authorize" button instead of a CLI command.
5. Theme / appearance inside Settings.
6. One canonical "Default model" setting.
7. A simple/advanced split: hide proxy, heap, watchdog, jitter, codemode, developer and fixture plugins behind "Advanced".
8. "Create global instructions file" on the Instructions page.
9. Explanations for "Needs setup" plugins *before* showing their 20+ fields.
10. A visible save state ("Saved ✓" / "Unsaved changes") on autosave pages and the JSON editor.
11. Help text or a link for "MCP untrusted", "Init git", "Knowledge base not indexed" on the folder card.
12. A page title/heading on most Settings pages. Many start straight with a section ("Ports", "Pi runtime", "Servers").

---

## 7. Top 10 frustrations (ranked)

1. **Locked out on first load.** "This browser is not authorized for local control. Run this on the machine … `pi-dashboard open`". Then "Connect a provider" / "Settings → Servers" end in a bare red **"Failed to load settings"**. Settings ▸ Security later claims "Localhost is always open". Losing the cookie locks you out again.
2. **Fake API key accepted as "Credentials configured", and the checklist ends at "3 of 3 done".** The first chat message returns a raw JSON `401 … invalid x-api-key` with no link to fix it. The session card shows "Failed", then "Idle" after a reload.
3. **Settings is a 46-item maze with no search.** 25 rail items + 21 plugin pages, an unlabelled last group, duplicated entries (Roles/Model roles, Skill Atlas ×2, Gateway vs Chat Gateway, Add-ons/Plugins/Extensions/Skills), and test fixtures ("Demo Plugin (fixture)", "Fixture Trusted Policy (test)") visible to users.
4. **Pre-checked "Also trust this folder in pi"**, which re-checks itself, plus an unprompted "Run worktree-init hook? gate: false / command: true" on a plain folder like /tmp. Security prompts I can't understand, with unsafe defaults.
5. **General page = 54 toggles (~4000 px)**, including the same help sentence repeated 7× and ~30 ALL-CAPS card-section switches. No live preview, while the folder-level version has one.
6. **The Settings overlay flaps and closes by itself** (repro in §3): it loops `/settings` ↔ `/settings/general` about every 8 s, deep links abort, and only closing the tab recovers. Settings also takes 3–10 s ("Loading settings…") to open every time.
7. **Contradictory state everywhere.** Header "Local Offline" while working. Server page says HTTP Port 8000 while I'm on :8300. "Enable Gateway" is ON while Gateway says "Not connected". "API KEYS · No API keys yet" right after adding a key. "Default model" lives in 4 places that disagree.
8. **Jargon wall.** "No provider catalogue has arrived from a pi session yet", "Second Port … path-prefix-less base URLs", "YOLO", "PROVISIONING REQUESTS", "om.* memory telemetry", "GLOBAL HARNESS PATHS (RELATIVE TO THE AGENT DIR)", "system-one … save it as enforce", "mtime / Jitter / opsx", raw config keys under every pi setting.
9. **Inconsistent layout and save behaviour.** Two rail items highlighted at once. Content widths change per page. Directory Settings is a separately styled modal that jumps size. Some pages autosave silently, some have Save, and the JSON editor has neither a visible Save nor validation.
10. **Phone is worse.** No onboarding checklist at all. Settings is a 46-tab horizontal strip that doesn't scroll to the active page. The folder actions menu gets cut off. The Restart button is always one tap away.
