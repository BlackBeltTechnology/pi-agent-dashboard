---
name: browser
description: 'Browser automation via the `agent-browser` CLI: drive websites or Electron apps (forms, clicks, screenshots, scraping, web-app/UI tests, the dashboard Electron shell) or the user''s own logged-in Chrome via browser relay/Panerelay (SSO/2FA); native desktop apps route to agent-desktop. Triggers: "open a website", "take a screenshot", "test this web app", "use my own browser", "control my desktop".'
license: Apache-2.0
allowed-tools: Bash(agent-browser:*), Bash(npx agent-browser:*), Bash(npx @panerelay/setup:*), Bash(curl:*), Bash(pi-dashboard:*)
metadata:
  author: pi-dashboard
  version: "1.4"
  vendoredFrom: agent-browser
  vendoredVersion: "0.41.2"
  verifiedAgainstCli: "0.41.2"
---

# browser

Composite skill that gives the agent eyes and hands for any browser-driven
task — web pages or Electron desktop apps — via the `agent-browser` CLI.

Three recipes:

- **Web automation** — generic web pages plus Pi Dashboard-specific helpers
  (dashboard URL detection, responsive testing, console-error hunting).
  Reference: [`references/web.md`](references/web.md).
- **Electron automation** — drive any Chromium-based Electron app, including
  a worked example for the Pi Dashboard's own shell via `--debug-cdp`.
  Reference: [`references/electron.md`](references/electron.md).
- **The user's own logged-in browser** — reach SSO/2FA-gated sites using the
  user's real cookies. Two paths:
  - **Pi Dashboard browser** (preferred when the pi session runs on the
    dashboard host) — `browser_connect` hands back a loopback CDP URL for the
    dedicated profile or a Chrome profile (Playwright Chrome Extension). Reference:
    [`references/dashboard-relay.md`](references/dashboard-relay.md).
  - **Panerelay extension bridge** (legacy) — a native-messaging host for when
    there is no loopback dashboard. Reference:
    [`references/own-browser.md`](references/own-browser.md).

**Native desktop apps** (Finder, Calculator, any non-web UI — "control my
desktop") are out of scope for `agent-browser`: use `agent-desktop` and read
[`references/desktop.md`](references/desktop.md) first — install, and the
macOS Accessibility/Screen Recording trap (permission belongs to
`pi-dashboard.app`, which must be code-signed).

## Step 0a — Preflight: `agent-browser` CLI (>= 0.41.2) must be installed

The skill does **not** bundle the CLI, and the dashboard's `browser` tool never
installs it. It needs `agent-browser` 0.41.2 or newer. Verify it through the dashboard tool
registry — recommend-only, nothing installs without an explicit `--install`:

```bash
pi-dashboard-ensure <extension-package-root>/package.json
```

`<extension-package-root>` is the package that ships this skill — three levels
above this SKILL.md's `.pi/skills/browser/` directory (in a global install:
`$(npm root -g)/@blackbelt-technology/pi-dashboard/node_modules/@blackbelt-technology/pi-dashboard-extension`).
The manifest (`pi.tools`) declares `agent-browser` (resolve) and `chromium`
(pw-browser); the registry answers `present` / `recommended` / `blocked` per
tool.

- `agent-browser: present` and `agent-browser --version` is 0.41.2 or newer → continue to Step 0b.
- `agent-browser: recommended` or `blocked`, or the version is older → halt and tell the user:

  > agent-browser CLI not installed (or older than 0.41.2). Run:
  >
  > ```
  > npm install -g agent-browser && agent-browser install
  > ```
  >
  > Then re-invoke the skill.

- `chromium` missing → mention the registry's Install hint
  (`npx playwright@1.62.1 install chromium`) only when the chosen recipe needs a
  CDP browser; the dropdown on the Settings → Tools row carries it.

Do **not** attempt `npm install`, `pi install`, or any other install command
on the user's behalf — they should make that choice explicitly.

## Step 0b — Auto-detect: route to the right recipe

After the preflight, decide which recipe applies. Run this 2-line probe:

```bash
if command -v lsof >/dev/null 2>&1; then
  CDP_LIVE=$(lsof -ti :9222 >/dev/null 2>&1 && echo yes || echo no)
else
  CDP_LIVE=$(nc -z 127.0.0.1 9222 2>/dev/null && echo yes || echo no)
fi
PD_RUNNING=$(pgrep -f "Pi Dashboard|pi-dashboard" >/dev/null 2>&1 && echo yes || echo no)
# Browser relay: the dashboard's own capability probe (see dashboard-relay.md).
RELAY=$(pi-dashboard api GET /api/browser/status 2>/dev/null || echo unavailable)
echo "CDP_LIVE=$CDP_LIVE PD_RUNNING=$PD_RUNNING RELAY=$RELAY"
```

Routing rule:

| `CDP_LIVE` | `PD_RUNNING` | Route to                  | Why                                         |
|------------|--------------|---------------------------|---------------------------------------------|
| yes        | yes          | `references/electron.md`  | Pi Dashboard Electron shell is attachable    |
| no         | yes          | `references/electron.md`  | Pi Dashboard is up but CDP off — `electron.md` shows the `--debug-cdp` launch instruction |
| any        | no           | `references/web.md`       | No Electron target running; default to web   |

**Override**: if the user's request is explicitly about a website (URL,
HTTPS host, "the dashboard at localhost:8000", etc.), route to
`references/web.md` regardless of what's running. Intent wins over capability.

**Override**: if the user's request is explicitly about an Electron app
that isn't Pi Dashboard (Slack, VS Code, Figma, …), route to
`references/electron.md` even when `PD_RUNNING=no` — that recipe covers
launching any Electron app with `--remote-debugging-port`.

**Override (login state)**: if the target needs the user's *existing*
session — "use my browser", "I'm already logged in", SSO/2FA, an internal
tool the agent cannot sign into — route to a login-state recipe regardless of
the probe. Pick by capability, in this order:

1. **`references/dashboard-relay.md`** when the pi session runs on the
   dashboard host and the dashboard browser is available. This is the preferred
   path; it needs no extra install. Call `browser_connect {}` first (it picks
   the dedicated profile by default); without that tool, use the recipe's REST
   fallback — the probe's `RELAY` must be a JSON object with `"enabled":true`
   and either `dedicated.available` or `"canOpenChrome":true`. A `headless`
   result from `browser_connect` for a login task is a stop, not a fallback.
2. **`references/own-browser.md`** (legacy Panerelay bridge) only when the
   dashboard browser is unavailable (`RELAY=unavailable`, `enabled:false`) or
   the session is remote. `browser_connect` never routes to Panerelay; this
   step is yours.

The default bundled browser starts logged out and cannot be made to inherit
those logins; `--profile` copies the profile and still loses macOS
Keychain-encrypted cookies. Prefer the bundled browser whenever login state is
irrelevant — it is faster and more capable. **Never** fall back to it for a
login-state task.

## Step 1 — Read the matched recipe and execute

Read the reference file selected above, then follow its workflow. All
references are self-contained; you do not need to read more than one.

**Challenge encountered**: if at any point the page is an interactive
anti-bot challenge (Cloudflare Turnstile, hCaptcha, reCAPTCHA, "Checking
your browser…") that withholds the content you asked for, stop and follow
[`references/challenge.md`](references/challenge.md). Do not retry, do not
switch `--session`, `--profile`, or provider, and do not run `close --all`.

## Notes

- **Vendoring**: `references/web.md` and `references/electron.md` are
  snapshots of upstream `agent-browser` skill content (`core` and
  `electron`) at CLI version 0.41.2. Other upstream skills (`dogfood`,
  `derive-client`, `slack`, `webmcp-gen`, …) are not vendored — load on
  demand with `agent-browser skills list` / `agent-browser skills get <name>`. See [`UPSTREAM.md`](UPSTREAM.md) for
  refresh procedure and [`LICENSE`](LICENSE) for upstream attribution.
  `references/own-browser.md`, `references/dashboard-relay.md`,
  `references/challenge.md`, and `references/desktop.md` are **authored, not vendored** — an upstream
  refresh must not overwrite them.
- **Login-state recipes**: `references/dashboard-relay.md` is the preferred
  path (Pi Dashboard browser relay); `references/own-browser.md` is the legacy
  Panerelay/native-messaging path for remote sessions with no loopback
  dashboard.
- **Three surfaces, one browser per session name**: the `browser` tool, the
  native MCP server (`agent-browser mcp`, see below) and `Bash: agent-browser …`
  all drive the *same* daemon and *same* Chrome for a given session name, with
  a shared active page. Probing with one mid-task can silently move the page out
  from under another. Pick one surface per task.
  - The dashboard's `browser` tool gives every pi session its **own**
    `pi-<hash>` browser automatically and names it in its result text (first
    call, and every `connect`). Run the relay `connect <cdpUrl>` step **through
    the `browser` tool**; for Bash or MCP on the same task pass
    `--session <that pi-… name>` (MCP: `"session"` arg). `--session default` and
    `close --all` are refused by the tool.
  - With a legacy `browser` tool whose results name no `pi-…` session (the
    `npm:pi-agent-browser` extension, or none loaded), every surface shares the
    `default` daemon: use `--session <name>` for an isolated browser and keep
    the shared-page caveats.
- **`eval` quoting**: with the dashboard `browser` tool, `eval "document.title"`
  runs the quoted expression (quote-aware argv, no shell). Only the legacy
  tool (no `pi-…` session named in its results) echoes the JS source and mangles
  regex escapes; there use the native MCP `agent_browser_eval` or
  `Bash: agent-browser eval …` instead.
- **Mockups and just-written files**: view them over HTTP (`serve_mockup`, an
  `http://` URL), not `file://` — the tool refuses a `file://` target that does
  not exist and the relay denies `file:` navigation.
- **Native MCP server (optional)**: `agent-browser mcp [--tools <profiles>]`
  exposes typed `agent_browser_*` tools over stdio. Profiles: `core`
  (default, small), `network`, `state`, `debug`, `tabs`, `react`, `mobile`,
  `all` (~156 tools). Register in `~/.pi/agent/mcp.json`:
  `{"mcpServers":{"agent-browser":{"type":"stdio","command":"agent-browser","args":["mcp","--tools","core"]}}}`
  (use an absolute `command` path under nvm). Call via
  `mcp({tool:"agent_browser_open", args:{url, session}})`. Each response
  carries ~1 KB `structuredContent` lifecycle JSON — prefer the CLI for long
  loops. One-shot without a stdio session: `agent-browser mcp call <tool> '<json>'`.
- **No CLI bundled**: agents installing the bridge extension get the
  skill text but not the CLI; install on demand per Step 0a.
- **User-local override**: if the user's project has its own
  `.pi/skills/browser/` skill, pi's local-wins precedence applies and
  this skill is shadowed — that's by design.
