# PI Dashboard — User-Facing Features

Curated subset of [`features.md`](features.md) that can be communicated to end users. Internal plumbing, CI/QA, packaging and refactor capabilities are excluded.

Rendered end-user guide: https://pi-dashboard.dev/docs/ (source `packages/docs-site`).

## Monitor & control your agents

- See every running pi session live in the browser — messages stream in as they happen
- Send prompts and slash commands from the browser; type mid-turn and it queues
- Per-session stats: tokens, cost, model, thinking level, context-usage bar, elapsed time
- Start new sessions from the dashboard (headless, tmux, or Windows Terminal)
- Resume ended sessions, or fork a session from any earlier message
- Stop a runaway agent: soft abort → force kill, session preserved for resume
- Rename sessions, auto-naming, tags, hide/show cards, drag-to-reorder, search & filter
- "Needs you" rollup — see at a glance which sessions are waiting on your answer
- Notification center: "Needs you" (open questions) and "To review" (finished, crashed or prompt-closed sessions you have not opened, with age; opening the session clears it). Split pill shows both counts
- "Agent fixes" page — agents leave a note when they change their own instructions; the page groups the notes by what you do next; you can share a note with later agents or keep it from them, say if a fix worked, ask an agent to check a fix (it suggests, you decide), or let an agent try another fix

## Chat experience

- Full markdown: syntax highlighting, Mermaid diagrams, LaTeX math, tables
- Images: paste from clipboard, inline screenshots/tool results, click-to-lightbox
- Slash-command autocomplete, `@file` autocomplete, `!`/`!!` shell commands, inline terminal
- Per-session drafts survive navigation; ↑/↓ recalls your prompt history
- Grouped tool calls, per-turn change summary with line counts, clickable URLs in output
- Smooth on huge transcripts — virtualized, no lag on long sessions
- Prompt rail beside the chat: one mark per prompt, hover to preview, click to jump, step with arrows
- View menu per session: choose which messages, reasoning, tool calls and notifications show; keep the newest tool group open and its last output visible until the turn ends
- Session context above the message box: live lanes for processes, changes, OpenSpec, a Preview lane that opens the agent's dev server, queue and side thread; new items pop up as closable rows above the folded line
- Dictate into the composer with the toolbar mic (or `Ctrl+M`); finished text lands in the draft in one edit and is never sent by itself
- Two speech engines in Settings: Soniox (cloud, API key; the server gives the browser only a short-lived key) and tinyasr (on-device WebAssembly; the model is downloaded once by the dashboard server, and it can miss phrases)
- The agent can ask you, with a card in chat, to sign in a command-line tool (GitHub, Google Cloud, npm, rclone or Cloudflare); it works from any device, and each tool keeps its own login

## Workspace

- Group sessions by project folder; pin folders, build workspaces, drag to reorder
- 4 themes, light/dark, MDI icons
- Mobile-friendly: swipe drawer, touch targets, install as a PWA
- Installed app (PWA, iPhone/iPad home screen) hides the install banner and the "plugins were updated, Refresh" message
- English + Simplified Chinese UI

## Built-in editor, files, terminal

- Monaco code editor inside the dashboard, side-by-side with chat
- File browser, diff viewer, markdown preview with search and zoomable diagrams
- Real terminal per folder (xterm.js), as a tab next to the editor
- Live preview of a local dev server inside the app
- Edit AGENTS.md / instructions files directly, project or global scope
- Search-only skills: list only pinned skills and look up the rest on demand, with optional skill hints (Settings ▸ Library ▸ Skills)

## Git & worktrees

- Branch shown per folder; switch branches from the UI
- Create and remove git worktrees from a dialog, with optional auto-init on spawn
- Uncommitted-changes badge with ahead/behind; review the diff and commit selected files from the card (AI-drafted commit message)

## Automation

- **Flows**: visual dashboard of multi-agent flows — agent cards, graph, live progress, abort, autonomous mode
- **Automations**: trigger sessions on a cron schedule or when a file appears
- **Goals**: set a goal with success criteria and budget; a supervisor keeps the agent working toward it
- **Subagent inspector**: watch subagents work live, pop out into a full view

## Knowledge base

- Per-folder searchable index of your markdown docs (fast full-text search)
- Auto-reindexes as you edit, stats and settings per folder

## Models & providers

- Sign in with one click: Anthropic, OpenAI Codex, GitHub Copilot, Gemini CLI, Antigravity
- Or paste API keys; add your own OpenAI/Anthropic/Google-compatible endpoint with a Test button
- Test a connected provider: one tiny reply from the dashboard server proves the model answers; auto-test after sign-in or save
- Switch models per session from the status bar; credentials apply to running sessions instantly
- Assign models to roles and save role presets
- Retry policy editor; quota/limit info surfaced
- Built-in OpenAI-compatible proxy — point any other tool at your dashboard's models

## Extensions & plugins

- Browse, search, install, update, remove pi packages from the UI (global or per-project)
- Package details form: click a Browse row → details + links to npm / repository; no in-app README
- Curated "recommended extensions" list
- Extensions can add their own dashboard screens and settings panels
- Connect several Google accounts, choose products per account, apply several access changes with one sign-in
- Connect Google without your own OAuth client: built-in pi-dashboard.dev sign-in (once verified)
- Bundled skills: `/dashboard:*` commands, browser automation, doctor, project-init
- Blender craft skills: eight agent-run Blender skills for modelling from specs or photos, materials, lighting, cameras, humans and animation
- Browser relay tab count is one chip in the app bar; its menu opens relay tabs in the selected session, or the last opened one when no session is selected
- OBS Studio chip in the app bar shows recording, virtual camera or not running at a glance; its popover switches scene, toggles recording and virtual camera, and opens the OBS panel
- OBS Studio group in the chat Context lane with record and virtual camera toggles

## OpenSpec workflow

- Browse changes, specs and archive; kanban-style board
- Tick tasks off from the UI, attach a proposal to a session, launch explore/new-change dialogs
- Approve OpenSpec pipeline trust from the dashboard or the desktop app, without a terminal

## Access from anywhere

- Discover dashboards on your network automatically (mDNS), open remote servers in a new tab from the header
- Header server icon shows where the dashboard runs: laptop = this computer (also when opened by its own network address), server icon = elsewhere (incl. a bridge-networked Docker container behind localhost)
- Share securely over the internet with a zrok tunnel + QR code
- Remote access dialog (toolbar): status landing for This computer, Devices on my network, Internet; four task wizards (Share over the internet, Let a phone or laptop in, Allow devices on my network, Connect to another machine) skip already-set steps
- Connect to another machine from the Remote access dialog
- Pair a phone by scanning a QR; OAuth login (GitHub, Google, Keycloak, OIDC) with an allowlist

## Desktop app

- Native app for macOS/Windows/Linux with setup wizard — no Node install needed
- Tray icon, auto-update, window state, built-in Doctor diagnostics
- pi sessions on the host can use ripgrep, fd, jq and uv without installing them; your own copies on `PATH` run first
- Connect to a remote or Docker-hosted dashboard instead of running locally

## Extras you get for free

- Convert PDF/DOCX/PPTX/XLSX/HTML to markdown and summarize them
- Transcribe meeting recordings to speaker-labelled subtitles
- Put participant names on Google Meet / Microsoft Teams transcripts from the highlighted tile in the video, locally
- Generate images (Gemini) and video storyboards (Veo)
- UI mockup design loop with accessibility scoring
- Optional grammar/spell check in the composer

## First run: connect, create, start

- Landing shows one ordered list, 3 steps: connect a model provider → create first project → start first session
- Progress line `n of 3 done` above list
- First pending step expanded, one primary button
- Done steps: one line + check
- Locked / later steps: one line, no controls — `Needs …` or `Waits for step 1`
- Step ②: field `Project name` prefilled `my-first-project`, primary `Create project`
- Step ②: link `Use an existing folder…` opens folder browser
- Create makes or reuses `~/Projects/<name>`; `Projects` root created if absent; never above home
- Project pinned automatically
- Existing folder: done row adds "That folder already existed, so it was pinned as-is." Gone once Landing unmounts
- Name rules: single path segment; no `/ \ : * ? " < > |`, no control chars, no trailing `.` or space, no `CON` `PRN` `AUX` `NUL` `COM0-9` `LPT0-9` (any extension), ≤255 UTF-8 bytes
- Invalid name: error between label and field; input kept
- Symlinked project folder must resolve inside `~/Projects`; symlinked `~/Projects` root allowed
- Claude subscription: finishing `anthropic` sign-in in Settings ▸ Providers shows inline prompt "Keep Claude requests on your subscription?" (Turn on / Not now)
- Authenticated `anthropic` row has "Claude subscription compat" switch (global, default off). Note "Needs the Flows plugin to take effect." when flows plugin disabled
- Landing step ① shows "Claude subscription requests may be billed as extra usage" + Turn on while off
- Failed save reverts switch with error toast
- One-time dismissible notice: legacy Anthropic messages package can be uninstalled when switch on and package still installed
