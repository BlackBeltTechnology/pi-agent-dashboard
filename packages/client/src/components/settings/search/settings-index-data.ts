/**
 * Static settings-search index: one entry per findable field (label, help text, section, config
 * key, keywords) plus the Get started steps (`page: "setup"`). Page titles are NOT here: they come
 * from the page registry / rail model at query time, so add-on pages merge in at runtime.
 * An entry's `id` is the field's `data-testid` (jump target); `section === "Advanced"` marks a
 * field inside its page's collapsed Advanced block. Plain-worded English, as the mock.
 * Plugin sections embedded on a page (`placement: embed`) are NOT here either: `embeddedSearchEntries`
 * derives them at runtime, so core names no plugin (settings-plugin-page-placement-seam, design D4).
 * Mirrors mockups/_locate/settings-index.ts. See change: redesign-settings-ux-and-onboarding (9.1).
 */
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
}

const E = (id: string, page: string, section: string, label: string, hint: string, key?: string, kw: string[] = []): SearchEntry => ({ id, page, section, label, hint, key, kw });

export const SEARCH_ENTRIES: ReadonlyArray<SearchEntry> = [
  E("setup-unlock", "setup", "Unlock this computer", "Unlock this computer", "Run one command in a terminal on the computer where pi runs.", undefined, ["terminal", "pi-dashboard open", "locked", "login"]),
  E("setup-preset", "setup", "Welcome", "How will you use pi dashboard?", "Only this computer, this computer and my phone, or from anywhere.", undefined, ["preset", "wifi", "remote", "lan"]),
  E("setup-provider", "setup", "Connect a model", "Connect a model", "Add an API key or sign in. It is tested before it counts as done.", undefined, ["api key", "provider", "anthropic", "openai", "ollama", "claude"]),
  E("setup-model", "setup", "Default model", "Pick your default model", "New sessions start with this model.", undefined, ["llm", "sonnet"]),
  E("setup-folder", "setup", "Project folder", "Allow a project folder", "Let pi read and change files in one folder.", undefined, ["trust", "grant", "permission"]),
  E("setup-phone", "setup", "Phone (optional)", "Pair your phone (optional)", "Scan the QR code on the same Wi-Fi, then confirm the code.", undefined, ["qr", "mobile", "iphone", "android", "pair"]),
  E("theme", "appearance", "Theme", "Mode", "Light, dark or follow your computer.", undefined, ["dark mode", "light mode", "colour", "palette"]),
  E("palette", "appearance", "Theme", "Palette", "Nine palettes, for example Nord or Solarized.", undefined, ["nord", "theme", "colour"]),
  E("language", "appearance", "Language", "Language", "The language of menus and buttons.", "language", ["locale", "translation"]),
  E("pwa-name", "appearance", "Home screen", "App name", "The name under the app icon. Saved on the server.", "dashboardName", ["pwa", "install", "icon"]),
  E("token-stats", "chat", "Message elements", "Token and cost line", "Token counts and cost under each answer.", "tokenStatsBar", ["usage", "price"]),
  E("context-bar", "chat", "Message elements", "Context usage bar", "How full the model's context window is.", "contextUsageBar", ["window", "tokens"]),
  E("fluid-motion", "chat", "Message elements", "Smooth motion", "Animate new rows and glide to the newest text.", "chatMotion", ["animation", "reduce motion"]),
  E("surface-auto-hide", "chat", "Message elements", "Auto-hide surfaced rows", "Rows above the collapsed session context fold away when their time runs out.", "dockSurfaceAutoHide", ["dock", "timeout", "notification"]),
  E("reasoning", "chat", "Reasoning", "Show the model's reasoning", "Show the model's thinking above its answer.", "reasoning", ["thinking", "chain of thought"]),
  E("reasoning-collapse", "chat", "Reasoning", "Fold after", "Fold a finished reasoning block after this many seconds. 0 = never fold.", "reasoningAutoCollapseMs", ["auto-collapse", "fold"]),
  E("tool-groups", "chat", "Tool calls", "Start tool groups folded", "Consecutive tool calls open folded; click to unfold.", "toolGroupDefaultCollapsed", ["compact", "fold"]),
  E("large-file", "chat", "Files", "Large-file limit", "Files bigger than this open as a download notice.", "editor.largeFileLimitMb", ["editor", "size"]),
  E("card-openspec", "session-cards", "Card rows", "OpenSpec change", "The attached change, its artifact chips and workflow actions.", "openspec", ["card", "spec"]),
  E("card-process", "session-cards", "Card rows", "Running processes", "Running shell commands and background processes.", "process", ["card", "pid"]),
  E("card-tags", "session-cards", "Lines", "Tags", "Your tags under the session name.", "tags", ["card", "label"]),
  E("card-context", "session-cards", "Lines", "Context usage bar", "Set once for the whole chat, in Chat › Message elements.", "contextUsageBar", ["card", "tokens", "usage"]),
  E("group-by", "sessions", "Session list", "Group sessions by", "The starting grouping on every device.", "defaultGroupBy", ["sort", "folder", "status"]),
  E("completed-first", "sessions", "Session list", "Finished sessions on top", "A finished session's card jumps to the top of its group.", "completedFirst", ["order", "sort"]),
  E("archive-after", "sessions", "Session list", "Archive ended sessions after (days)", "Ended sessions older than this leave the live list.", "sessionList.archiveAfterDays", ["cleanup", "hide"]),
  E("auto-init", "sessions", "Worktrees", "Run setup script automatically", "Runs the folder's setup script after a worktree session starts, if you trusted it.", undefined, ["git", "branch", "worktree"]),
  E("worktree-buttons", "sessions", "Worktrees", "Show New Worktree buttons", "Shows + Worktree on folders and on OpenSpec rows.", "gitWorktreeEnabled", ["git", "branch", "worktree"]),
  E("retry", "sessions", "Reliability", "Retry when the provider fails", "pi tries again after overload or a dropped connection.", "retry.enabled", ["429", "rate limit", "backoff"]),
  E("ask-timeout", "sessions", "Reliability", "Question waits for (seconds)", "After this, a question from the agent is cancelled.", "askUserPromptTimeoutSeconds", ["ask_user", "question", "wait"]),
  E("push", "sessions", "Notifications", "Notify this browser", "Tell this browser when a session needs you.", undefined, ["phone", "alert", "push"]),
  E("session-heap", "sessions", "Advanced", "Memory limit per session (MB)", "Stops a runaway session before it uses all your RAM.", "sessionHeap.maxOldSpaceMb", ["heap", "memory", "oom", "max-old-space-size"]),
  E("strategy", "sessions", "Advanced", "How + Session starts pi", "Headless, or inside a tmux window you can attach to.", "spawnStrategy", ["tmux", "headless", "spawn", "session strategy"]),
  E("git-path", "sessions", "Advanced", "Git source (Windows)", "Only needed when git is not on your PATH.", "windowsGitSource", ["windows", "git.exe"]),
  E("agents-md", "agent-instructions", "Instruction files", "AGENTS.md", "Rules pi reads at the start of every session in this folder.", undefined, ["rules", "system prompt", "guidelines"]),
  E("anthropic-key", "providers", "Connected", "Anthropic API key", "Lets pi call Claude models. Tested when you save it.", undefined, ["claude", "token", "secret", "credential"]),
  E("openai-key", "providers", "Connected", "OpenAI API key", "Lets pi call GPT models. Tested when you save it.", undefined, ["gpt", "token", "secret"]),
  E("add-provider", "providers", "Connected", "Add provider", "Anthropic, OpenAI, Google Gemini, OpenRouter, Ollama and more.", undefined, ["connect", "login", "oauth"]),
  E("default-model", "default-model", "Default model", "Default model", "Used by every new session unless a role or folder says otherwise.", "defaultModel", ["llm", "claude", "sonnet"]),
  E("thinking", "default-model", "Default model", "Thinking level", "How hard the model thinks before it answers.", "defaultThinkingLevel", ["reasoning", "effort"]),
  E("proxy-enabled", "model-proxy", "Sharing", "Share models with other apps", "Apps on this computer can call your connected providers.", "modelProxy.enabled", ["api proxy", "openai compatible"]),
  E("proxy-keys", "model-proxy", "Access keys for apps", "Access keys for apps", "Keys other tools use to call pi's model proxy. Not your provider keys.", undefined, ["api proxy", "openai compatible"]),
  E("proxy-port", "model-proxy", "Advanced", "Extra port", "Extra port for apps that can't use a /v1 path.", "modelProxy.secondPort", ["listen", "port"]),
  E("preset", "security-overview", "Who can open the dashboard", "Who can reach this dashboard", "Only this computer, this Wi-Fi, or from anywhere. Sets the options below together.", undefined, ["lan", "tunnel", "remote", "bind"]),
  E("csp", "security-overview", "Advanced", "Content security policy", "Set by environment. Limits what the dashboard page may load.", "PI_DASHBOARD_CSP (environment)", ["trusted types", "csp"]),
  E("tunnel", "remote-access", "Anyone with the link", "Reachable by link", "Opens a private link through a tunnel.", "tunnel.enabled", ["gateway", "zrok", "public url", "remote access", "watchdog"]),
  E("watchdog", "remote-access", "Advanced", "Reconnect the tunnel if it drops", "Checks the tunnel and restarts it when it stops answering.", "tunnel.watchdog.enabled", ["tunnel", "reconnect"]),
  E("probe", "remote-access", "Advanced", "Check the tunnel every (seconds)", "How often pi tests that the tunnel still answers.", "tunnel.watchdog.intervalMs", ["tunnel", "health check"]),
  E("oauth", "remote-access", "Anyone with the link", "Sign-in providers", "Google or GitHub accounts that may sign in.", undefined, ["oauth", "login", "sso"]),
  E("allowed-users", "remote-access", "Anyone with the link", "Who may sign in", "One email or username per line.", "auth.allowedUsers", ["allowlist", "users", "email"]),
  E("bypass-urls", "remote-access", "Advanced", "Paths that skip sign-in", "For webhooks. Each path prefix is open to everyone.", "auth.bypassUrls", ["webhook", "prefix"]),
  E("pair-a-device", "remote-access", "Devices", "Pair a device", "Shows a QR code and a pairing link for your phone.", undefined, ["phone", "qr", "mobile", "code"]),
  E("trust-mode", "remote-access", "On my Wi-Fi", "Each device pairs once with a code", "On is the safe default. Off lets whole networks in without a code.", "network.trustMode", ["trusted networks", "enforce", "pair"]),
  E("legacy-toggle", "remote-access", "On my Wi-Fi", "Trust whole networks", "Any device on the listed networks gets full access without a code. Use only on a network you fully control.", "network.trustMode", ["legacy", "trusted networks", "bypass", "login"]),
  E("trusted-networks", "remote-access", "On my Wi-Fi", "Hosts that skip sign-in", "These hostnames never ask for a login. Leave empty unless you run a trusted proxy.", "auth.bypassHosts", ["allowlist", "trusted", "login", "password"]),
  E("bind-hosts", "remote-access", "On my Wi-Fi", "Addresses this dashboard answers on", "Requests for any other name are refused. Stops DNS-rebinding attacks.", "allowedHosts", ["host header", "dns rebinding", "bind", "address"]),
  E("yolo", "folder-access", "Stop asking", "Stop asking in this folder (YOLO)", "Skips file prompts for a set time. A countdown shows while it is on.", undefined, ["permission", "prompt", "timer"]),
  E("trust-mirror", "folder-access", "Trusted in pi", "Let this folder's extensions start automatically", "They run code with your permissions. Off unless you trust the folder.", "piTrustMirror", ["mcp", "extension", "trust"]),
  E("grants", "folder-access", "Allowed folders", "Folders pi may change", "Folders pi may read and change without asking. Remove a row to take it back.", "accessGrants", ["grant", "path", "allow"]),
  E("vault", "secrets", "Vault", "Saved accounts and variables", "Passwords and tokens pi can hand to a session. Stored encrypted.", undefined, ["credentials", "env", "token"]),
  E("sudo", "secrets", "Sudo", "Remember sudo for (minutes)", "After you type the password once, it is kept for this long. Never above 60.", "sudoCredentialPrompt.cacheMinutes", ["password", "grace"]),
  E("openspec-on", "openspec", "Watching", "Watch OpenSpec changes", "Looks for new proposals and task progress.", "openspec.enabled", ["proposal", "spec"]),
  E("openspec-poll", "openspec", "Advanced", "Check every (seconds)", "Lower is fresher but uses more CPU.", "openspec.pollIntervalSeconds", ["poll", "slow tick", "refresh"]),
  E("openspec-spawns", "openspec", "Advanced", "Checks at the same time", "How many folders may be checked at once, 1 to 16.", "openspec.maxConcurrentSpawns", ["concurrency", "parallel", "cpu"]),
  E("retry-pi", "pi", "Network", "Retry on overload", "pi's own retry for model errors, separate from the dashboard's.", "retry.enabled", ["429", "backoff"]),
  E("images", "pi", "Terminal", "Show images in the terminal", "Only for terminals that can draw pictures.", undefined, ["picture", "screenshot"]),
  E("http-port", "server", "Ports", "Web port", "The address you open in a browser. Restart to change it.", "port", ["listen", "http", "address"]),
  E("pi-port", "server", "Ports", "pi connection port", "How pi sessions reach the dashboard.", "piPort", ["bridge", "websocket", "gateway"]),
  E("bind", "server", "Ports", "Who can connect", "Only this computer (127.0.0.1) keeps the dashboard private.", "bindHost", ["bind", "lan", "0.0.0.0", "address", "port", "interface", "listen"]),
  E("auto-shutdown", "server", "Idle shutdown", "Stop the server when idle", "Quits after no sessions for a while.", "autoShutdown", ["exit", "idle"]),
  E("server-heap", "server", "Memory", "Server memory limit (MB)", "The server restarts if it grows past this.", "serverHeap.maxOldSpaceMb", ["heap", "ram", "oom", "max-old-space-size"]),
  E("replay", "server", "Advanced", "Events kept per session", "Older events are dropped from memory, never from disk.", "memoryLimits.maxEventsPerSession", ["history", "buffer", "memory"]),
  E("servers", "other-dashboards", "Known dashboards", "Other dashboards", "Dashboards on other machines you can open from here.", "knownServers", ["peer", "remote servers", "discovery"]),
  E("build-reload", "developer", "Build", "Rebuild when pi reloads", "Rebuilds the dashboard code every time you reload pi.", "devBuildOnReload", ["vite"]),
  E("plugin-internals", "developer", "Add-ons", "Show plugin internals", "Adds hidden diagnostics to plugin pages.", undefined, ["debug"]),
  E("fixtures", "developer", "Add-ons", "Show test fixtures", "Lists the test fixture plugin pages used by tests.", undefined, ["fixture", "test"]),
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
