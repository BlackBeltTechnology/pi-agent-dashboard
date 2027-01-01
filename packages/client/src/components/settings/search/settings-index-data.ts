/**
 * Static settings-search index: one entry per findable field (label, help text, section, config
 * key, keywords) plus the Get started steps (`page: "setup"`). Page titles are NOT here: they come
 * from the page registry / rail model at query time, so add-on pages merge in at runtime.
 * An entry's `id` is the field row's `data-testid` (jump target); `block` names the collapsible block
 * holding the row (e.g. "Session memory limits"). Plain-worded English, as the mock. Coverage of the
 * rendered pages is enforced by `__tests__/settings-index-drift.test.ts` (settings-search-coverage).
 * Plugin sections embedded on a page (`placement: embed`) are NOT here either: `embeddedSearchEntries`
 * derives them at runtime, so core names no plugin (settings-plugin-page-placement-seam, design D4).
 * Mirrors mockups/_locate/settings-index.ts. See change: redesign-settings-ux-and-onboarding (9.1).
 */
import { PI_SETTING_CATEGORIES, PI_SETTINGS_SCHEMA } from "@blackbelt-technology/pi-dashboard-shared/pi-settings-schema.js";
import { choiceOptions, defaultText, ENABLED_MODELS_DEF, EXTRA_ROWS } from "../pi-settings-form.js";

export interface SearchEntry {
  id: string;
  /** Built-in page id, or `setup` for a Get started step. */
  page: string;
  section: string;
  label: string;
  hint: string;
  /** Config key shown as a code chip and matched by name. */
  key?: string;
  kw: string[];
  /** Plugin entry: `data-config-key` of the field to jump to (exact match, never a selector). */
  configKey?: string;
  /** Option labels of a select / segmented / radio row (searchable). */
  options?: string[];
  /** Other labels the row shows under another configuration; matched like `label`. */
  altLabels?: string[];
  /** Title of the collapsible block holding the row; such a row also matches "advanced". */
  block?: string;
}

type Extra = Pick<SearchEntry, "options" | "altLabels" | "block"> & { section?: string };

const E = (id: string, page: string, section: string, label: string, hint: string, key?: string, kw: string[] = [], extra?: Omit<Extra, "section">): SearchEntry => ({ id, page, section, label, hint, key, kw, ...extra });
/** A row inside a collapsible block; `section` only when the row has its own sub-heading, else the block title shows. */
const B = (block: string, id: string, page: string, label: string, hint: string, key?: string, kw: string[] = [], { section = "", ...extra }: Extra = {}): SearchEntry => E(id, page, section, label, hint, key, kw, { ...extra, block });

/**
 * System › pi rows, derived from the same static schema the page renders (`pi-settings-row-<key>`), so pi's
 * settings stay indexed without hand upkeep. Options = the select's "Default (x)" + choice labels; the
 * theme row's options come from data. See change: settings-search-coverage (user decision during ship-it).
 */
function piSettingsEntries(): SearchEntry[] {
  const section = new Map<string, string>(PI_SETTING_CATEGORIES.map((c) => [c.id, c.label]));
  const typed = PI_SETTINGS_SCHEMA.map((d) => {
    const choice = d.kind !== "int" && d.kind !== "string" && d.key !== "theme" && d.key !== ENABLED_MODELS_DEF.key;
    const scope = d.key === ENABLED_MODELS_DEF.key ? ["All models", "Selected only"] : undefined;
    const options = choice ? [`Default (${defaultText(d)})`, ...choiceOptions(d).map((o) => o.label)] : scope;
    return E(`pi-settings-row-${d.key}`, "pi", section.get(d.category) ?? "", d.label, d.hint, d.key, [], options && { options });
  });
  const extras = EXTRA_ROWS.map((r) => E(`pi-settings-row-${r.key}`, "pi", section.get(r.category) ?? "", r.label, r.hint, r.key));
  return [...typed, ...extras];
}

export const SEARCH_ENTRIES: ReadonlyArray<SearchEntry> = [
  E("setup-unlock", "setup", "Unlock this computer", "Unlock this computer", "Run one command in a terminal on the computer where pi runs.", undefined, ["terminal", "pi-dashboard open", "locked", "login"]),
  E("setup-preset", "setup", "Welcome", "How will you use pi dashboard?", "Only this computer, this computer and my phone, or from anywhere.", undefined, ["preset", "wifi", "remote", "lan"]),
  E("setup-provider", "setup", "Connect a model", "Connect a model", "Add an API key or sign in. It is tested before it counts as done.", undefined, ["api key", "provider", "anthropic", "openai", "ollama", "claude"]),
  E("setup-model", "setup", "Default model", "Pick your default model", "New sessions start with this model.", undefined, ["llm", "sonnet"]),
  E("setup-folder", "setup", "Project folder", "Allow a project folder", "Let pi read and change files in one folder.", undefined, ["trust", "grant", "permission"]),
  E("setup-phone", "setup", "Phone (optional)", "Pair your phone (optional)", "Scan the QR code on the same Wi-Fi, then confirm the code.", undefined, ["qr", "mobile", "iphone", "android", "pair"]),
  E("appearance-mode-row", "appearance", "Theme", "Mode", "Light, dark or follow your computer. Saved in this browser only.", undefined, ["dark mode", "light mode", "colour", "theme"], { options: ["System", "Light", "Dark"] }),
  E("appearance-palette-row", "appearance", "Theme", "Palette", "Nine palettes, for example Nord or Solarized. Saved in this browser only.", undefined, ["nord", "theme", "colour"]),
  E("appearance-language", "appearance", "Language", "Language", "The language of menus and labels. What you and the model write is never translated.", "language", ["locale", "translation"], { options: ["English", "简体中文", "Magyar"] }),
  E("appearance-app-name", "appearance", "Home screen", "App name", "The name under the app icon. Leave empty to use this machine's name.", "dashboardName", ["pwa", "install", "icon"]),
  E("chat-tokens", "chat", "Message elements", "Token and cost line", "Token counts and cost under each answer.", "tokenStatsBar", ["usage", "price"]),
  E("chat-context", "chat", "Message elements", "Context usage bar", "How full the model's context window is.", "contextUsageBar", ["window", "tokens"]),
  E("chat-separator", "chat", "Message elements", "Line between turns", "A thin line showing the model, how long the turn took and the time.", "turnMetadata", ["divider", "metadata"]),
  E("chat-changes", "chat", "Message elements", "Files changed per turn", "A table of files added, changed or deleted by each turn.", "changeSummaryTable", ["diff", "summary"]),
  E("chat-reserve", "chat", "Message elements", "Keep status line space", "Keeps the status line's space when idle, so the message box doesn't jump.", "reserveProcessLineAtIdle", ["layout", "jump"]),
  E("chat-motion", "chat", "Message elements", "Smooth motion", "Animate new rows and glide to the newest text.", "chatMotion", ["animation", "reduce motion"]),
  E("chat-surface-auto-hide", "chat", "Message elements", "Auto-hide surfaced rows", "Rows above the collapsed session context fold away when their time runs out.", "dockSurfaceAutoHide", ["dock", "timeout", "notification"]),
  E("chat-notify", "chat", "Message elements", "Extension notifications", "Errors and questions that need an answer always appear.", "notifyMinLevel", ["toast", "notice"], { options: ["Everything", "Results and warnings", "Warnings only", "Failures only"] }),
  E("chat-reasoning", "chat", "Reasoning", "Show the model's reasoning", "Show the model's thinking above its answer.", "reasoning", ["thinking", "chain of thought"]),
  E("chat-fold", "chat", "Reasoning", "Fold after", "Fold a finished reasoning block after this many seconds. 0 = never fold.", "reasoningAutoCollapseMs", ["auto-collapse", "fold"]),
  E("chat-keep-open", "chat", "Reasoning", "Keep open until the turn ends", "Ignore the fold timer while the turn is still running.", "keepReasoningOpenUntilTurnEnds", ["fold"]),
  E("chat-inline", "chat", "Reasoning", "No height limit", "Let reasoning run down the chat instead of scrolling inside its own box.", "reasoningInlineFlow", ["scroll", "height"]),
  E("chat-tool-groups", "chat", "Tool calls", "Tool groups", "Auto folds a finished group, Keep last holds the newest one open, Folded never opens by itself.", "toolGroupDefaultCollapsed, keepLastToolGroupOpen", ["compact", "fold", "collapse"], { options: ["Auto", "Keep last open", "Folded"] }),
  E("chat-results", "chat", "Tool calls", "Show what a tool returned", "The result, not just that the tool ran.", "toolResults", ["output"]),
  E("chat-open-last", "chat", "Tool calls", "Open the last call's output", "In any open group, the newest finished call shows its output.", "openLastToolCall", ["result", "expand"]),
  E("chat-tools", "chat", "Tool calls", "Show these tools", "Other = every remaining tool, including MCP tools.", "toolCalls", ["mcp", "bash", "edit"]),
  E("chat-large-file", "chat", "Files", "Large-file limit", "Files bigger than this open as a download notice.", "editor.largeFileLimitMb", ["editor", "size"]),
  B("Advanced", "chat-debug", "chat", "Show raw bridge events", "Raw traffic between pi and the dashboard. Noisy; for debugging.", "debugTools", ["debug", "events"]),
  E("card-row-openspec", "session-cards", "Card rows", "OpenSpec change", "The attached change, its artifact chips and workflow actions.", undefined, ["card", "spec"]),
  E("card-row-git", "session-cards", "Card rows", "Git status", "The branch and its changes on the session card.", undefined, ["card", "branch"]),
  E("card-row-process", "session-cards", "Card rows", "Running processes", "Running shell commands and background processes.", undefined, ["card", "pid"]),
  E("card-row-openspec-badge", "session-cards", "Lines", "OpenSpec phase line", "The phase of the attached OpenSpec change.", undefined, ["card", "spec"]),
  E("card-row-tags", "session-cards", "Lines", "Tags", "Your tags under the session name.", undefined, ["card", "label"]),
  E("card-row-spawn", "session-cards", "Lines", "New session / New worktree buttons", "The buttons that start a session or a worktree from the card.", undefined, ["card", "spawn"]),
  E("card-row-context-bar", "session-cards", "Lines", "Context usage bar", "Set once for the whole chat, in Chat › Message elements.", "contextUsageBar", ["card", "tokens", "usage"]),
  E("card-row-folder-git", "session-cards", "Folder card", "Git row", "The folder's branch line.", undefined, ["card", "folder", "branch"]),
  E("card-row-folder-banner", "session-cards", "Folder card", "Setup banner", "The banner asking you to finish a folder's setup.", undefined, ["card", "folder"]),
  E("card-row-folder-openspec", "session-cards", "Folder card", "OpenSpec pill", "The folder's OpenSpec summary.", undefined, ["card", "folder", "spec"]),
  E("card-row-folder-create", "session-cards", "Folder card", "Create buttons", "The folder's + Session and + Worktree buttons.", undefined, ["card", "folder", "spawn"]),
  E("card-row-folder-ended", "session-cards", "Folder card", "Ended sessions row", "The folder's line of ended sessions.", undefined, ["card", "folder", "history"]),
  E("card-row-fx-status-animation", "session-cards", "Effects", "Animated status colours", "Status colours move while a session is busy.", undefined, ["card", "animation"]),
  E("card-row-fx-selected-glow", "session-cards", "Effects", "Glow on the selected card", "A soft glow around the open session's card.", undefined, ["card", "highlight"]),
  E("sessions-default-model-row", "sessions", "New sessions", "Default model", "Used for brand-new sessions. A resumed session keeps its own model.", undefined, ["llm", "model"]),
  E("sessions-auto-name", "sessions", "New sessions", "Name new sessions for me", "Gives a new session a short name from its first message.", "autoNameSessions", ["title", "rename"]),
  E("group-by", "sessions", "Session list", "Group sessions by", "The starting grouping on every device.", "defaultGroupBy", ["sort", "folder", "status"], { options: ["None", "Folder", "Status"] }),
  E("sessions-reattach", "sessions", "Session list", "When a session reconnects", "Where a still-running session goes after the dashboard restarts.", "reattachPlacement", ["order", "restart"], { options: ["Move to the top", "Up only if streaming", "Keep my own order"] }),
  E("completed-first", "sessions", "Session list", "Finished sessions on top", "A finished session's card jumps to the top of its group.", "completedFirst", ["order", "sort"]),
  E("sessions-question-first", "sessions", "Session list", "Sessions with a question on top", "A session that needs an answer jumps to the top of its group.", "questionFirst", ["order", "sort", "ask"]),
  E("sessions-folder-mode", "sessions", "Session list", "Folder list", "The accordion keeps the folder you work in open and condenses the rest.", "folderListMode", ["accordion", "folders"], { options: ["All folders open", "Only the focused one"] }),
  E("sessions-peek", "sessions", "Session list", "Peek at folders that need you", "A condensed folder still shows sessions that are streaming or asking.", "folderAttentionPeek", ["attention", "folders"]),
  E("archive-after", "sessions", "Session list", "Archive ended sessions after", "Ended sessions older than this leave the live list.", "sessionList.archiveAfterDays", ["cleanup", "hide", "days"]),
  E("sessions-archive-sweep", "sessions", "Session list", "Check every", "How often the server looks for ended sessions past that age.", "sessionList.archiveSweepIntervalMinutes", ["archive", "cleanup"]),
  E("sessions-focus", "sessions", "Session list", "Focus mode", "A one-click minimal sidebar over your normal settings.", undefined, ["minimal", "sidebar"]),
  E("sessions-focus-profile", "sessions", "Session list", "Focus profile", "What focus mode hides.", undefined, ["minimal", "sidebar"]),
  E("worktree-buttons", "sessions", "Worktrees", "Show New Worktree buttons", "Shows + Worktree on folders and on OpenSpec rows.", "gitWorktreeEnabled", ["git", "branch", "worktree"]),
  E("auto-init", "sessions", "Worktrees", "Run setup script automatically", "Runs the folder's setup script after a worktree session starts, if you trusted it.", undefined, ["git", "branch", "worktree"]),
  E("retry", "sessions", "Reliability", "Retry when the provider fails", "pi tries again after overload or a dropped connection.", "retry.enabled", ["429", "rate limit", "backoff"]),
  E("retry-maxretries", "sessions", "Reliability", "Tries", "How many times to try again before the turn fails.", "retry.maxRetries", ["retry", "attempts"]),
  E("retry-basedelay", "sessions", "Reliability", "First wait", "The wait doubles after each try, up to the longest wait.", "retry.baseDelayMs", ["retry", "backoff", "delay"]),
  E("retry-maxdelay", "sessions", "Reliability", "Longest wait", "Caps every wait.", "retry.maxAgentDelayMs", ["retry", "backoff", "delay"]),
  E("retry-provider-row", "sessions", "Reliability", "Provider request controls", "Timeout and retries inside the provider layer.", undefined, ["retry", "provider"]),
  E("retry-provider-timeout", "sessions", "Reliability", "Request timeout", "Empty = the SDK's own default.", "retry.provider.timeoutMs", ["retry", "provider"]),
  E("retry-provider-maxretries", "sessions", "Reliability", "Provider-side retries", "Retries the provider SDK makes itself.", "retry.provider.maxRetries", ["retry", "provider"]),
  E("retry-provider-maxdelay", "sessions", "Reliability", "Longest server-requested wait", "0 removes the limit.", "retry.provider.maxRetryDelayMs", ["retry", "provider", "retry-after"]),
  E("sessions-reopen", "sessions", "Reliability", "After a shutdown or crash", "If sessions were running when the machine shut down, offer to reopen them.", "reopenSessionsAfterShutdown", ["restore", "resume"], { options: ["Ask me", "Reopen automatically", "Never"] }),
  E("ask-timeout", "sessions", "Reliability", "Question waits for", "After this, a question from the agent is cancelled.", "askUserPromptTimeoutSeconds", ["ask_user", "question", "wait", "seconds"]),
  E("sessions-spawn-timeout", "sessions", "Reliability", "New session connect time", "After + Session, how long to wait for pi to connect before reporting a failure.", "spawnRegisterTimeoutMs", ["spawn", "timeout"]),
  E("push", "sessions", "Notifications", "Notify this browser", "Tell this browser when a session needs you.", undefined, ["phone", "alert", "push"]),
  B("Advanced", "session-heap-max-old-space", "sessions", "Memory limit per session", "Stops a runaway session before it uses all your RAM.", "sessionHeap.maxOldSpaceMb", ["heap", "memory", "oom", "max-old-space-size", "mb"]),
  B("Advanced", "strategy", "sessions", "How + Session starts pi", "Headless, or inside a tmux window you can attach to.", "spawnStrategy", ["tmux", "headless", "spawn", "session strategy"], { options: ["Headless (lighter)", "Tmux (attachable)"] }),
  B("Advanced", "git-path", "sessions", "Git source (Windows)", "Only needed when git is not on your PATH.", "windowsGitSource", ["windows", "git.exe"], { options: ["Auto", "Installed Git only", "Bundled Git only"] }),
  B("Advanced", "sessions-bash-src", "sessions", "Bash for commands (Windows)", "Changes the PATH order only while the Git source is bundled.", "windowsBashSource", ["windows", "bash.exe", "wsl"], { options: ["Bundled bash", "bash.exe on PATH (WSL)"] }),
  E("instructions-page", "agent-instructions", "Instruction files", "AGENTS.md", "Rules pi reads at the start of every session in this folder.", undefined, ["rules", "system prompt", "guidelines"]),
  E("anthropic-key", "providers", "Connected", "Anthropic API key", "Lets pi call Claude models. Tested when you save it.", undefined, ["claude", "token", "secret", "credential"]),
  E("openai-key", "providers", "Connected", "OpenAI API key", "Lets pi call GPT models. Tested when you save it.", undefined, ["gpt", "token", "secret"]),
  E("add-provider", "providers", "Connected", "Add provider", "Anthropic, OpenAI, Google Gemini, OpenRouter, Ollama and more.", undefined, ["connect", "login", "oauth"]),
  E("default-model", "default-model", "Default model", "Default model", "Used by every new session unless a role or folder says otherwise. The thinking level sits beside it.", "defaultModel", ["llm", "claude", "sonnet", "thinking", "thinking level", "effort"]),
  E("proxy-enabled", "model-proxy", "Sharing", "Share models with other apps", "Apps on this computer can call your connected providers.", "modelProxy.enabled", ["api proxy", "openai compatible"]),
  E("proxy-addr-openai", "model-proxy", "Sharing", "OpenAI-style address", "The address apps that speak the OpenAI API call.", undefined, ["api proxy", "openai compatible", "url"]),
  E("proxy-addr-anthropic", "model-proxy", "Sharing", "Anthropic-style address", "The address apps that speak the Anthropic API call.", undefined, ["api proxy", "url"]),
  E("proxy-default", "model-proxy", "Sharing", "Default model", "Used for requests that name no model. It follows the Default model.", undefined, ["api proxy", "llm"]),
  B("Advanced", "proxy-second-port", "model-proxy", "Extra port", "Extra port for apps that can't use a /v1 path.", "modelProxy.secondPort", ["listen", "port"]),
  B("Advanced", "proxy-default-override", "model-proxy", "Use a different default", "Leave empty to follow the Default model.", "modelProxy.defaultModel", ["api proxy", "llm"]),
  E("proxy-keys", "model-proxy", "Access keys for apps", "Access keys for apps", "Keys other tools use to call pi's model proxy. Not your provider keys.", undefined, ["api proxy", "openai compatible"]),
  E("who-can-reach", "security-overview", "Who can open the dashboard", "Who can reach this dashboard", "Only this computer, this Wi-Fi, or from anywhere. Sets the options below together.", undefined, ["lan", "tunnel", "remote", "bind", "preset"]),
  B("Advanced", "host-check-mode", "security-overview", "Host check", "Refuses requests under a host name not on the list. Stops DNS rebinding.", "hostGate.mode", ["dns rebinding", "host header"], { options: ["Enforce (recommended)", "Report only"] }),
  B("Advanced", "allowed-hosts-editor", "security-overview", "Extra allowed host names", "Bare host names only: no https:// and no port.", "allowedHosts", ["host header", "allowlist"]),
  B("Advanced", "host-gate-observed", "security-overview", "Admitted hosts and recent refusals", "What the host check admits right now and which names it refused.", undefined, ["host header", "refused"]),
  B("Advanced", "trusted-types", "security-overview", "Trusted Types", "Blocks risky script injection in the browser.", "security.trustedTypes", ["xss", "csp"], { options: ["Default (report only)", "Enforce", "Off"] }),
  B("Advanced", "csp", "security-overview", "Content Security Policy", "Set by environment. Limits what the dashboard page may load.", "PI_DASHBOARD_CSP (environment)", ["trusted types", "csp"]),
  B("Advanced", "bypass-urls-editor", "security-overview", "Paths that skip sign-in", "For webhooks. Each path prefix is open to everyone.", "auth.bypassUrls", ["webhook", "prefix"]),
  E("tunnel", "remote-access", "Anyone with the link", "Reachable by link", "Opens a private link through a tunnel.", "tunnel.enabled", ["gateway", "zrok", "public url", "remote access", "watchdog"]),
  E("signin-row-GitHub", "remote-access", "Anyone with the link", "Sign-in providers", "Google or GitHub accounts that may sign in.", undefined, ["oauth", "login", "sso"]),
  E("allowed-users", "remote-access", "Anyone with the link", "Who may sign in", "One email or username per line.", "auth.allowedUsers", ["allowlist", "users", "email"]),
  E("redirect-base", "remote-access", "Anyone with the link", "Public address for sign-in", "The address people type in their browser. Register the same address with the sign-in provider.", "auth.redirectBaseUrl", ["oauth", "callback", "redirect"]),
  E("signed-in", "remote-access", "Anyone with the link", "People who signed in", "People who signed in through the tunnel.", undefined, ["users", "sessions"]),
  E("pair-a-device", "remote-access", "Devices", "Pair a device", "Shows a QR code and a pairing link for your phone.", undefined, ["phone", "qr", "mobile", "code"]),
  E("lan-requests", "remote-access", "On my Wi-Fi", "Let devices on this network ask to join", "A phone on your Wi-Fi can ask to connect. You still approve it with a code.", "pairing.acceptLanRequests", ["pair", "lan", "phone"]),
  E("trust-mode", "remote-access", "On my Wi-Fi", "Each device pairs once with a code", "On is the safe default. Off lets whole networks in without a code.", "network.trustMode", ["trusted networks", "enforce", "pair"]),
  E("legacy-toggle", "remote-access", "On my Wi-Fi", "Trust whole networks", "Any device on the listed networks gets full access without a code. Use only on a network you fully control.", "network.trustMode", ["legacy", "trusted networks", "bypass", "login"]),
  E("trusted-networks", "remote-access", "On my Wi-Fi", "Hosts that skip sign-in", "These hostnames never ask for a login. Leave empty unless you run a trusted proxy.", "auth.bypassHosts", ["allowlist", "trusted", "login", "password"], { altLabels: ["Networks that may ask to join"] }),
  E("bind-hosts", "remote-access", "On my Wi-Fi", "Addresses this dashboard answers on", "Requests for any other name are refused. Stops DNS-rebinding attacks.", "allowedHosts", ["host header", "dns rebinding", "bind", "address"]),
  B("Advanced", "watchdog", "remote-access", "Keep the link alive", "Checks the link and reconnects it if it drops.", "tunnel.watchdog.enabled", ["tunnel", "reconnect", "watchdog"], { section: "Keep the link alive" }),
  B("Advanced", "probe", "remote-access", "Check every", "How often the link is tested.", "tunnel.watchdog.intervalMs", ["tunnel", "health check", "seconds"], { section: "Keep the link alive" }),
  B("Advanced", "reconnect-after", "remote-access", "Reconnect after", "Failed checks in a row.", "tunnel.watchdog.failureThreshold", ["tunnel", "watchdog", "failures"], { section: "Keep the link alive" }),
  B("Advanced", "probe-timeout", "remote-access", "Wait up to", "Time to wait for each check.", "tunnel.watchdog.probeTimeoutMs", ["tunnel", "watchdog", "timeout"], { section: "Keep the link alive" }),
  E("yolo-start", "folder-access", "Stop asking", "Stop asking for a while", "Skips file prompts for a set time. A countdown shows while it is on.", undefined, ["yolo", "permission", "prompt", "timer"], { options: ["15 min", "30 min", "1 hour"] }),
  E("grants", "folder-access", "Allowed folders", "Folders pi can use", "Folders pi may read and change without asking. Remove a row to take it back.", "accessGrants", ["grant", "path", "allow"]),
  E("trust-new", "folder-access", "Trusted in pi", "Trust folders added without a dialog", "Dialogs always open with \"Trust this folder\" off.", "piTrustMirror.sources.pinned", ["trust", "extension", "mcp"]),
  E("trust-precedence", "folder-access", "Trusted in pi", "Which trust wins", "Dashboard trust takes precedence over pi's defaultProjectTrust.", undefined, ["trust", "defaultProjectTrust"]),
  E("trust-agent-dir", "folder-access", "Trusted in pi", "pi agent directory", "The entries in pi's own trust store in this directory are listed with the dashboard's.", undefined, ["trust", "agent dir"]),
  B("Trust settings", "mirror-enabled", "folder-access", "Use dashboard trust in pi", "Off: dashboard trust is never used, pi asks as it did before.", "piTrustMirror.enabled", ["trust", "mirror", "extension", "mcp"], { section: "Trusted in pi" }),
  B("Trust settings", "mirror-cover-interactive", "folder-access", "Also cover sessions you start yourself", "Off: dashboard trust covers dashboard-started headless sessions only.", "piTrustMirror.coverInteractive", ["trust", "mirror", "interactive"], { section: "Trusted in pi" }),
  B("Trust settings", "mirror-live-query", "folder-access", "Ask the running session", "A session asks the dashboard live, so a trusted folder is covered at once.", "piTrustMirror.liveQuery", ["trust", "mirror", "live"], { section: "Trusted in pi" }),
  B("Trust settings", "mirror-live-timeout", "folder-access", "Live check timeout (ms)", "Empty = default. Values are clamped to 50–1000 ms.", "piTrustMirror.liveQueryTimeoutMs", ["trust", "mirror", "timeout"], { section: "Trusted in pi" }),
  B("Trust settings", "mirror-source-worktreeInit", "folder-access", "Setup scripts", "Folders whose worktree setup script you trusted.", "piTrustMirror.sources.worktreeInit", ["trust", "mirror", "worktree"], { section: "Trusted in pi" }),
  B("Trust settings", "mirror-source-workflow", "folder-access", "Workflows", "Folders a workflow runs in.", "piTrustMirror.sources.workflow", ["trust", "mirror", "flow"], { section: "Trusted in pi" }),
  B("Trust settings", "mirror-source-folderWorkspaces", "folder-access", "Folders in workspaces", "Folders that belong to a workspace.", "piTrustMirror.sources.folderWorkspaces", ["trust", "mirror", "workspace"], { section: "Trusted in pi" }),
  B("Trust settings", "mirror-source-yolo", "folder-access", "Stop asking", "Folders where Stop asking is on.", "piTrustMirror.sources.yolo", ["trust", "mirror", "yolo"], { section: "Trusted in pi" }),
  B("Trust settings", "mirror-source-accessGrants", "folder-access", "Access grants", "Folders pi may change.", "piTrustMirror.sources.accessGrants", ["trust", "mirror", "grant"], { section: "Trusted in pi" }),
  B("Advanced", "path-gate", "folder-access", "Check files outside the session folder", "pi asks before it reads or writes a folder you have not allowed.", "agentPathGate.enabled", ["permission", "path", "gate"]),
  B("Advanced", "prompt-enabled", "folder-access", "Ask before using files", "pi shows an access prompt when it needs a folder you have not allowed.", "accessGrants.promptEnabled", ["permission", "prompt"]),
  B("Advanced", "path-gate-timeout", "folder-access", "Answer within (seconds)", "No answer in time denies the access (the agent is told why).", "agentPathGate.timeoutSeconds", ["permission", "timeout"]),
  E("vault-section", "secrets", "Vault", "Saved accounts and variables", "Passwords and tokens pi can hand to a session. Stored encrypted.", undefined, ["credentials", "env", "token", "vault"]),
  E("sudo-grace", "secrets", "Sudo", "Remember sudo for", "After you type the password once, it is kept for this long. Never above 60 minutes.", "sudoCredentialPrompt.cacheMinutes", ["password", "grace", "minutes"], { options: ["Ask every time", "5 minutes", "15 minutes", "30 minutes", "1 hour"] }),
  B("Advanced", "sudo-enabled", "secrets", "Ask for sudo passwords in the dashboard", "When a command needs sudo, ask here instead of failing.", "sudoCredentialPrompt.enabled", ["password", "sudo"]),
  B("Advanced", "sudo-timeout", "secrets", "Answer within (seconds)", "5 to 600 seconds. No answer in time fails that sudo call.", "sudoCredentialPrompt.timeoutMs", ["password", "sudo", "timeout"]),
  E("os-enabled", "openspec", "Watching", "Watch OpenSpec changes", "Looks for new proposals and task progress.", "openspec.enabled", ["proposal", "spec"]),
  B("Advanced", "os-poll-interval", "openspec", "Check every", "Lower is fresher but uses more CPU.", "openspec.pollIntervalSeconds", ["poll", "slow tick", "refresh", "seconds"]),
  B("Advanced", "os-jitter", "openspec", "Spread checks out", "Adds a random wait so many folders are not all checked at the same moment.", "openspec.jitterSeconds", ["poll", "random"]),
  B("Advanced", "os-concurrency", "openspec", "Checks at the same time", "How many folders may be checked at once, 1 to 16.", "openspec.maxConcurrentSpawns", ["concurrency", "parallel", "cpu"]),
  B("Advanced", "os-change-detection", "openspec", "Skip unchanged changes", "Re-reads a change only when its files changed.", "openspec.changeDetection", ["poll", "cache"], { options: ["Skip unchanged", "Always re-read"] }),
  E("server-web-port", "server", "Ports", "Web port", "The address you open in a browser. Restart to change it.", "port", ["listen", "http", "address"]),
  E("server-pi-port", "server", "Ports", "pi connection port", "How pi sessions reach the dashboard.", "piPort", ["bridge", "websocket", "gateway"]),
  E("server-bind", "server", "Ports", "Who can connect", "Only this computer (127.0.0.1) keeps the dashboard private.", "bindHost", ["bind", "lan", "0.0.0.0", "address", "port", "interface", "listen"], { options: ["Only this computer (127.0.0.1)", "Any device on my network (0.0.0.0)"] }),
  E("server-auto-shutdown", "server", "Idle shutdown", "Stop the server when idle", "Quits after no sessions for a while.", "autoShutdown", ["exit", "idle"]),
  E("server-idle-seconds", "server", "Idle shutdown", "Idle for", "Counts from the last session event, not the last page view.", "shutdownIdleSeconds", ["exit", "idle", "seconds"]),
  E("server-heap-max-old-space", "server", "Memory", "Server memory limit", "The server restarts if it grows past this.", "serverHeap.maxOldSpaceMb", ["heap", "ram", "oom", "max-old-space-size", "mb"]),
  B("Session memory limits", "server-max-events", "server", "Events kept per session", "Older events are dropped from memory, never from disk.", "memoryLimits.maxEventsPerSession", ["history", "buffer"]),
  B("Session memory limits", "server-max-bytes", "server", "Size kept per session", "Oldest tool and subagent noise goes first. 0 = unlimited.", "memoryLimits.maxBytesPerSession", ["mib", "buffer"]),
  B("Session memory limits", "server-max-string", "server", "Longest stored text", "Long strings inside stored events are cut to this length. 0 = never cut.", "memoryLimits.maxStringFieldSize", ["truncate", "chars"]),
  B("Session memory limits", "server-ws-buffer", "server", "Browser send buffer", "A slow browser past this falls behind: messages to it are dropped, not queued.", "memoryLimits.maxWsBufferBytes", ["websocket", "backpressure"]),
  B("Session memory limits", "server-max-total", "server", "Total size across sessions", "Idle sessions are evicted first and re-read from their transcript when reopened.", "memoryLimits.maxTotalEventBytes", ["budget", "evict"]),
  B("Session memory limits", "server-max-cached", "server", "Sessions kept in memory", "Beyond this, the least recently used idle session is evicted.", "memoryLimits.maxCachedSessions", ["evict", "lru", "cache"]),
  B("Session memory limits", "server-max-replay", "server", "Events sent when reopening", "Keeps the start and the latest messages; earlier ones load on demand.", "memoryLimits.maxReplayEvents", ["history", "load", "reopen"]),
  B("Session memory limits", "server-replay-mode", "server", "Replay window shape", "Keep start and recent pins the opening messages; Recent only opens on the latest.", "memoryLimits.replayWindowMode", ["history", "reopen", "tail"], { options: ["Keep start and recent", "Recent only"] }),
  E("known", "other-dashboards", "Known dashboards", "Other dashboards", "Dashboards on other machines you can open from here.", "knownServers", ["peer", "remote servers", "discovery"]),
  E("discovery-switch", "other-dashboards", "Find on this network", "Look for dashboards on this network", "Shows dashboards on your Wi-Fi so you can add them. This computer becomes visible to them.", undefined, ["discovery", "mdns", "lan"]),
  E("dev-build-on-reload", "developer", "Build", "Rebuild when pi reloads", "Rebuilds the dashboard code every time you reload pi.", "devBuildOnReload", ["vite"]),
  E("dev-keeper-log", "developer", "Build", "Keep a log per session", "Writes keeper logs for new sessions: lifecycle lines and pi's output.", "keeperLog.capturePiOutput", ["debug", "log"]),
  E("dev-plugin-internals", "developer", "Add-ons", "Show plugin internals", "Adds hidden diagnostics to plugin pages.", undefined, ["debug"]),
  E("fixtures-row", "developer", "Add-ons", "Show test fixtures", "Lists the test fixture plugin pages used by tests.", undefined, ["fixture", "test"]),
  ...piSettingsEntries(),
];

/** One search entry per honoured embedded plugin section: its title, found on its host page. */
export function embeddedSearchEntries(embeds: ReadonlyMap<string, ReadonlyArray<{ pluginId: string; title: string }>>): SearchEntry[] {
  const out: SearchEntry[] = [];
  for (const [page, sections] of embeds) {
    for (const s of sections) out.push(E(`embedded-plugin-${s.pluginId}`, page, s.title, s.title, "", undefined, [s.pluginId]));
  }
  return out;
}

/** The slice of a plugin row the search merge reads. */
export interface PluginSearchRow {
  id: string;
  displayName: string;
  status?: { enabled?: boolean; loaded?: boolean } | null;
  searchEntries?: ReadonlyArray<{ label: string; configKey?: string; keywords?: string[] }>;
}

/**
 * Index entries a plugin manifest declared (`searchEntries`), for loaded AND enabled plugins only.
 * Text is kept as plain strings (rendered as text nodes). `pageKeyOf` places an embedded plugin on
 * its host page; default is the add-on page `plugins/<id>`. See change: settings-hotfix (D2).
 */
export function pluginSearchEntries(rows: ReadonlyArray<PluginSearchRow>, pageKeyOf: (pluginId: string) => string = (id) => `plugins/${id}`): SearchEntry[] {
  const out: SearchEntry[] = [];
  for (const r of rows) {
    if (!r.searchEntries?.length || r.status?.enabled !== true || r.status?.loaded !== true) continue;
    const page = pageKeyOf(r.id);
    r.searchEntries.forEach((e, i) => {
      out.push({ id: `plugin-${r.id}-${i}`, page, section: r.displayName, label: e.label, hint: "", key: e.configKey, kw: e.keywords ?? [], configKey: e.configKey });
    });
  }
  return out;
}
