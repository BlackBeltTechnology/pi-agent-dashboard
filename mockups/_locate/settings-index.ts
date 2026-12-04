// Shared settings SEARCH INDEX (helper module, NOT a mock): every field's label, description,
// section, config key and keywords, plus the Get started steps. Default index of the rail search in
// `settings-next.tsx`, so every settings mock searches descriptions, not just page names
// (e.g. "qr code" -> Devices › Pair a device and Get started › Phone (optional)).
// Moved from mock settings-search. See change: redesign-settings-ux-and-onboarding (audit F18).
import { ADDON_PAGES, findItem, NEXT_GROUPS, type SearchHit } from "./settings-next.tsx";

export type FType = "toggle" | "number" | "select" | "text" | "action";
export interface Entry {
  id: string; page: string; section: string; label: string; hint: string; key?: string; type: FType;
  scope: "global" | "both"; kw: string[]; changed?: boolean; value?: string | number | boolean; options?: string[];
}
export const E = (id: string, page: string, section: string, label: string, hint: string, key: string | undefined, type: FType, scope: "global" | "both", kw: string[] = [], o: Partial<Entry> = {}): Entry =>
  ({ id, page, section, label, hint, key, type, scope, kw, ...o });

export const INDEX: Entry[] = [
  // Get started (setup flow steps): found like any setting, opens the step.
  E("setup-unlock", "setup", "Unlock this computer", "Unlock this computer", "Run one command in a terminal on the computer where pi runs.", undefined, "action", "global", ["terminal", "pi-dashboard open", "locked", "login"]),
  E("setup-preset", "setup", "Welcome", "How will you use pi dashboard?", "Only this computer, this computer and my phone, or from anywhere.", undefined, "action", "global", ["preset", "wifi", "remote", "lan"]),
  E("setup-provider", "setup", "Connect a model", "Connect a model", "Add an API key or sign in. It is tested before it counts as done.", undefined, "action", "global", ["api key", "provider", "anthropic", "openai", "ollama", "claude"]),
  E("setup-model", "setup", "Default model", "Pick your default model", "New sessions start with this model.", undefined, "action", "global", ["llm", "sonnet"]),
  E("setup-folder", "setup", "Project folder", "Allow a project folder", "Let pi read and change files in one folder.", undefined, "action", "global", ["trust", "grant", "permission"]),
  E("setup-phone", "setup", "Phone (optional)", "Pair your phone (optional)", "Scan the QR code on the same Wi-Fi, then confirm the code.", undefined, "action", "global", ["qr", "mobile", "iphone", "android", "pair"]),
  // Workspace › Appearance
  E("theme", "appearance", "Theme", "Mode", "Light, dark or follow your computer.", undefined, "select", "global", ["dark mode", "light mode", "colour", "palette"], { options: ["System", "Dark", "Light"] }),
  E("palette", "appearance", "Theme", "Palette", "Nine palettes, for example Nord or Solarized.", undefined, "select", "global", ["nord", "theme", "colour"], { options: ["Base", "Nord", "Solarized"] }),
  E("language", "appearance", "Language", "Language", "The language of menus and buttons.", "language", "select", "global", ["locale", "translation"], { options: ["English", "Deutsch", "Magyar"] }),
  E("pwa-name", "appearance", "Home screen", "App name", "The name under the app icon. Saved on the server.", "dashboardName", "text", "global", ["pwa", "install", "icon"]),
  // Workspace › Chat
  E("token-stats", "chat", "Message elements", "Token and cost line", "Token counts and cost under each answer.", "tokenStatsBar", "toggle", "global", ["usage", "price"], { value: true }),
  E("context-bar", "chat", "Message elements", "Context usage bar", "How full the model's context window is.", "contextUsageBar", "toggle", "global", ["window", "tokens"], { value: true, changed: true }),
  E("fluid-motion", "chat", "Message elements", "Smooth motion", "Animate new rows and glide to the newest text.", "chatMotion", "toggle", "global", ["animation", "reduce motion"], { value: true }),
  E("reasoning", "chat", "Reasoning", "Show the model's reasoning", "Show the model's thinking above its answer.", "reasoning", "toggle", "global", ["thinking", "chain of thought"], { value: true, changed: true }),
  E("reasoning-collapse", "chat", "Reasoning", "Fold after", "Fold a finished reasoning block after this many seconds. 0 = never fold.", "reasoningAutoCollapseMs", "number", "global", ["auto-collapse", "fold"], { value: 30 }),
  E("tool-groups", "chat", "Tool calls", "Start tool groups folded", "Consecutive tool calls open folded; click to unfold.", "toolGroupDefaultCollapsed", "toggle", "global", ["compact", "fold"], { value: false }),
  E("large-file", "chat", "Files", "Large-file limit", "Files bigger than this open as a download notice.", "editor.largeFileLimitMb", "number", "global", ["editor", "size"], { value: 10 }),
  // Workspace › Session cards (folder-overridable)
  E("card-openspec", "session-cards", "Card rows", "OpenSpec change", "The attached change, its artifact chips and workflow actions.", "openspec", "toggle", "both", ["card", "spec"], { value: true }),
  E("card-process", "session-cards", "Card rows", "Running processes", "Running shell commands and background processes.", "process", "toggle", "both", ["card", "pid"], { value: true }),
  E("card-tags", "session-cards", "Lines", "Tags", "Your tags under the session name.", "tags", "toggle", "both", ["card", "label"], { value: false }),
  E("card-context", "session-cards", "Lines", "Context usage bar", "Set once for the whole chat, in Chat › Message elements.", "contextUsageBar", "action", "global", ["card", "tokens", "usage"]),
  // Workspace › Sessions
  E("group-by", "sessions", "Session list", "Group sessions by", "The starting grouping on every device.", "defaultGroupBy", "select", "global", ["sort", "folder", "status"], { options: ["None", "Status", "Folder"] }),
  E("completed-first", "sessions", "Session list", "Finished sessions on top", "A finished session's card jumps to the top of its group.", "completedFirst", "toggle", "global", ["order", "sort"], { value: false }),
  E("archive-after", "sessions", "Session list", "Archive ended sessions after (days)", "Ended sessions older than this leave the live list.", "sessionList.archiveAfterDays", "number", "global", ["cleanup", "hide"], { value: 30 }),
  E("auto-init", "sessions", "Worktrees", "Run setup script automatically", "Runs the folder's setup script after a worktree session starts, if you trusted it.", undefined, "toggle", "global", ["git", "branch", "worktree"], { value: true }),
  E("worktree-buttons", "sessions", "Worktrees", "Show New Worktree buttons", "Shows + Worktree on folders and on OpenSpec rows.", "gitWorktreeEnabled", "toggle", "global", ["git", "branch", "worktree"], { value: true }),
  E("retry", "sessions", "Reliability", "Retry when the provider fails", "pi tries again after overload or a dropped connection.", "retry.enabled", "toggle", "global", ["429", "rate limit", "backoff"], { value: true }),
  E("ask-timeout", "sessions", "Reliability", "Question waits for (seconds)", "After this, a question from the agent is cancelled.", "askUserPromptTimeoutSeconds", "number", "global", ["ask_user", "question", "wait"], { value: 300 }),
  E("push", "sessions", "Notifications", "Notify this browser", "Tell this browser when a session needs you.", undefined, "toggle", "global", ["phone", "alert", "push"], { value: false }),
  E("session-heap", "sessions", "Advanced", "Memory limit per session (MB)", "Stops a runaway session before it uses all your RAM.", "sessionHeap.maxOldSpaceMb", "number", "global", ["heap", "memory", "oom", "max-old-space-size"], { value: 512 }),
  E("strategy", "sessions", "Advanced", "How + Session starts pi", "Headless, or inside a tmux window you can attach to.", "spawnStrategy", "select", "global", ["tmux", "headless", "spawn", "session strategy"], { options: ["Headless", "tmux"] }),
  E("git-path", "sessions", "Advanced", "Git source (Windows)", "Only needed when git is not on your PATH.", "windowsGitSource", "select", "global", ["windows", "git.exe"], { options: ["Auto", "Installed Git only", "Bundled Git only"] }),
  // Workspace › Agent instructions
  E("agents-md", "agent-instructions", "Instruction files", "AGENTS.md", "Rules pi reads at the start of every session in this folder.", undefined, "action", "both", ["rules", "system prompt", "guidelines"]),
  // Models
  E("anthropic-key", "providers", "Connected", "Anthropic API key", "Lets pi call Claude models. Tested when you save it.", undefined, "text", "global", ["claude", "token", "secret", "credential"]),
  E("openai-key", "providers", "Connected", "OpenAI API key", "Lets pi call GPT models. Tested when you save it.", undefined, "text", "global", ["gpt", "token", "secret"]),
  E("add-provider", "providers", "Connected", "Add provider", "Anthropic, OpenAI, Google Gemini, OpenRouter, Ollama and more.", undefined, "action", "global", ["connect", "login", "oauth"]),
  E("default-model", "default-model", "Default model", "Default model", "Used by every new session unless a role or folder says otherwise.", "defaultModel", "select", "global", ["llm", "claude", "sonnet"], { options: ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"] }),
  E("thinking", "default-model", "Default model", "Thinking level", "How hard the model thinks before it answers.", "defaultThinkingLevel", "select", "global", ["reasoning", "effort"], { options: ["off", "low", "medium", "high"] }),
  E("roles", "default-model", "Roles", "Model roles", "Name a model for planning, coding, review and fast jobs.", undefined, "action", "global", ["planning", "preset"]),
  E("proxy-enabled", "model-proxy", "Sharing", "Share models with other apps", "Apps on this computer can call your connected providers.", "modelProxy.enabled", "toggle", "global", ["api proxy", "openai compatible"], { value: false }),
  E("proxy-keys", "model-proxy", "Access keys for apps", "Access keys for apps", "Keys other tools use to call pi's model proxy. Not your provider keys.", undefined, "action", "global", ["api proxy", "openai compatible"]),
  E("proxy-port", "model-proxy", "Advanced", "Extra port", "Extra port for apps that can't use a /v1 path.", "modelProxy.secondPort", "number", "global", ["listen", "port"], { value: 4000 }),
  // Security & access
  E("preset", "security-overview", "Who can open the dashboard", "Who can reach this dashboard", "Only this computer, this Wi-Fi, or from anywhere. Sets the options below together.", undefined, "select", "global", ["lan", "tunnel", "remote", "bind"], { options: ["Only this computer", "Phone on my Wi-Fi", "From anywhere"] }),
  E("csp", "security-overview", "Advanced", "Content security policy", "Set by environment. Limits what the dashboard page may load.", "PI_DASHBOARD_CSP (environment)", "text", "global", ["trusted types", "csp"]),
  E("tunnel", "remote-access", "Advanced", "Reachable by link", "Opens a private link through a tunnel.", "tunnel.enabled", "toggle", "global", ["gateway", "zrok", "public url", "remote access", "watchdog"], { value: false }),
  E("watchdog", "remote-access", "Tunnel", "Reconnect the tunnel if it drops", "Checks the tunnel and restarts it when it stops answering.", "tunnel.watchdog.enabled", "toggle", "global", ["tunnel", "reconnect"], { value: true }),
  E("probe", "remote-access", "Tunnel", "Check the tunnel every (seconds)", "How often pi tests that the tunnel still answers.", "tunnel.watchdog.intervalMs", "number", "global", ["tunnel", "health check"], { value: 60 }),
  E("oauth", "remote-access", "Sign-in", "Sign-in providers", "Google or GitHub accounts that may sign in.", undefined, "action", "global", ["oauth", "login", "sso"]),
  E("allowed-users", "remote-access", "Sign-in", "Who may sign in", "One email or username per line.", "auth.allowedUsers", "text", "global", ["allowlist", "users", "email"]),
  E("bypass-urls", "remote-access", "Advanced", "Paths that skip sign-in", "For webhooks. Each path prefix is open to everyone.", "auth.bypassUrls", "text", "global", ["webhook", "prefix"]),
  E("pair", "devices", "Pair a device", "Pair a device", "Shows a QR code and a pairing link for your phone.", undefined, "action", "global", ["phone", "qr", "mobile", "code"]),
  E("paired", "devices", "Paired devices", "Paired devices", "Dana's MacBook and Dana's iPhone. Unpair one to sign it out.", undefined, "action", "global", ["unpair", "revoke"]),
  E("trust-mode", "devices", "How devices get in", "Each device pairs once with a code", "On is the safe default. Off lets whole networks in without a code.", "network.trustMode", "toggle", "global", ["trusted networks", "enforce", "pair"], { value: true }),
  E("bypass-hosts", "devices", "Advanced", "Hosts that skip sign-in", "These hostnames never ask for a login. Leave empty unless you run a trusted proxy.", "auth.bypassHosts", "text", "global", ["allowlist", "trusted", "login", "password"]),
  E("allowed-hosts", "devices", "Advanced", "Addresses this dashboard answers on", "Requests for any other name are refused. Stops DNS-rebinding attacks.", "allowedHosts", "text", "global", ["host header", "dns rebinding", "bind", "address"]),
  E("yolo", "folder-access", "Stop asking", "Stop asking in this folder (YOLO)", "Skips file prompts for a set time. A countdown shows while it is on.", undefined, "toggle", "both", ["permission", "prompt", "timer"], { value: false }),
  E("trust-mirror", "folder-access", "Trusted in pi", "Let this folder's extensions start automatically", "They run code with your permissions. Off unless you trust the folder.", "piTrustMirror", "toggle", "both", ["mcp", "extension", "trust"], { value: false }),
  E("grants", "folder-access", "Allowed folders", "Folders pi may change", "~/code/pi-agent-dashboard and below. Remove a row to take it back.", "accessGrants", "action", "both", ["grant", "path", "allow"]),
  E("vault", "secrets", "Vault", "Saved accounts and variables", "Passwords and tokens pi can hand to a session. Stored encrypted.", undefined, "action", "global", ["credentials", "env", "token"]),
  E("sudo", "secrets", "Sudo", "Remember sudo for (minutes)", "After you type the password once, it is kept for this long. Never above 60.", "sudoCredentialPrompt.cacheMinutes", "number", "global", ["password", "grace"], { value: 5 }),
  // Extend
  E("addon-review", "add-ons", "Installed", "pi-dashboard-code-review-toolkit", "Adds the /review prompt and the CodeRabbit gate.", undefined, "toggle", "both", ["review", "coderabbit", "lint"], { value: true }),
  E("skill-review", "library", "Skills", "review-code", "Skill: a careful inline review of the current diff.", undefined, "action", "both", ["review", "critique", "skill"]),
  E("skill-code-review", "library", "Skills", "code-review", "Skill: runs CodeRabbit before you ship.", undefined, "action", "both", ["review", "coderabbit"]),
  E("openspec-on", "openspec", "Watching", "Watch OpenSpec changes", "Looks for new proposals and task progress.", "openspec.enabled", "toggle", "global", ["proposal", "spec"], { value: true }),
  E("openspec-poll", "openspec", "Advanced", "Check every (seconds)", "Lower is fresher but uses more CPU.", "openspec.pollIntervalSeconds", "number", "global", ["poll", "slow tick", "refresh"], { value: 60 }),
  E("openspec-spawns", "openspec", "Advanced", "Checks at the same time", "How many folders may be checked at once, 1 to 16.", "openspec.maxConcurrentSpawns", "number", "global", ["concurrency", "parallel", "cpu"], { value: 3 }),
  // System
  E("retry-pi", "pi", "Network", "Retry on overload", "pi's own retry for model errors, separate from the dashboard's.", "retry.enabled", "toggle", "global", ["429", "backoff"], { value: true }),
  E("images", "pi", "Terminal", "Show images in the terminal", "Only for terminals that can draw pictures.", undefined, "toggle", "global", ["picture", "screenshot"], { value: true }),
  E("http-port", "server", "Ports", "Web port", "The address you open in a browser. Restart to change it.", "port", "number", "global", ["listen", "http", "address"], { value: 8000 }),
  E("pi-port", "server", "Ports", "pi connection port", "How pi sessions reach the dashboard.", "piPort", "number", "global", ["bridge", "websocket", "gateway"], { value: 9999 }),
  E("bind", "server", "Ports", "Who can connect", "Only this computer (127.0.0.1) keeps the dashboard private.", "bindHost", "select", "global", ["bind", "lan", "0.0.0.0", "address", "port", "interface", "listen"], { options: ["Only this computer", "Any device on my network", "One network interface"] }),
  E("auto-shutdown", "server", "Idle shutdown", "Stop the server when idle", "Quits after no sessions for a while.", "autoShutdown", "toggle", "global", ["exit", "idle"], { value: false }),
  E("server-heap", "server", "Memory", "Server memory limit (MB)", "The server restarts if it grows past this.", "serverHeap.maxOldSpaceMb", "number", "global", ["heap", "ram", "oom", "max-old-space-size"], { value: 4096 }),
  E("replay", "server", "Advanced", "Events kept per session", "Older events are dropped from memory, never from disk.", "memoryLimits.maxEventsPerSession", "number", "global", ["history", "buffer", "memory"], { value: 200 }),
  E("servers", "other-dashboards", "Known dashboards", "Other dashboards", "Dashboards on other machines you can open from here.", "knownServers", "action", "global", ["peer", "remote servers", "discovery"]),
  E("build-reload", "developer", "Build", "Rebuild when pi reloads", "Rebuilds the dashboard code every time you reload pi.", "devBuildOnReload", "toggle", "global", ["vite"], { value: false }),
  E("plugin-internals", "developer", "Add-ons", "Show plugin internals", "Adds hidden diagnostics to plugin pages.", undefined, "toggle", "global", ["debug"], { value: false }),
  E("fixtures", "developer", "Add-ons", "Show test fixtures", "Lists the demo plugin pages used by tests.", undefined, "toggle", "global", ["demo"], { value: false }),
  // Add-on settings pages (labels follow the add-on mocks; add-on config keys live in each add-on)
  E("ctx-window", "p-context-mode", "Search", "Search window (ms)", "Searches closer together than this are batched.", undefined, "number", "global", ["throttle", "rate limit"], { value: 60000 }),
  E("discord-token", "p-discord", "Bot", "Discord bot token", "Lets pi post in your Discord server.", undefined, "text", "global", ["bot", "secret"]),
  E("mcp-timeout", "p-mcp", "Servers", "MCP start timeout (seconds)", "How long a server may take to start.", undefined, "number", "global", ["mcp", "model context protocol"], { value: 30 }),
  E("quota-refresh", "p-quota", "Refresh", "Refresh quota every (minutes)", "How often provider usage is read.", undefined, "number", "global", ["usage", "limit"], { value: 5 }),
];

// ---------------------------------------------------------------------------------------------
// Search: ranked, field-level, adapted to the shared rail's SearchHit.
// ---------------------------------------------------------------------------------------------
const norm = (s: string) => s.toLowerCase();
/** Lazy: settings-next imports this module, so NEXT_GROUPS is not ready at load time. */
const folderPages = () => new Set(NEXT_GROUPS.flatMap((g) => g.items.filter((i) => i.folder).map((i) => i.id)));

export function settingsSearch(query: string, scope: "global" | "folder"): SearchHit[] {
  const FOLDER_PAGES = folderPages();
  const terms = norm(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const hits: (SearchHit & { score: number })[] = [];
  const pages = [...NEXT_GROUPS.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label }))), ...ADDON_PAGES.map((i) => ({ ...i, group: "Add-on settings" }))];
  for (const p of pages) {
    if (scope === "folder" && !p.folder) continue;
    if (terms.every((t) => norm(p.label).includes(t) || norm(p.group).includes(t)))
      hits.push({ id: `page-${p.id}`, page: p.id, label: p.label, crumb: `${p.group} › ${p.label}`, why: "page", score: 40 + (norm(p.label).startsWith(terms[0]) ? 10 : 0) });
  }
  for (const e of INDEX) {
    const f = findItem(e.page);
    let score = 0; let why: string | undefined;
    const ok = terms.every((t) => {
      if (norm(e.label).includes(t)) { score += norm(e.label).startsWith(t) ? 30 : 20; return true; }
      if (norm(e.hint).includes(t)) { score += 6; why ??= e.hint; return true; }
      if (norm(e.section).includes(t)) { score += 8; return true; }
      if (f && norm(f.item.label).includes(t)) { score += 7; return true; }
      if (e.key && norm(e.key).includes(t)) { score += 12; return true; }
      const k = e.kw.find((w) => norm(w).includes(t));
      if (k) { score += 5; why ??= `matches “${k}”`; return true; }
      return false;
    });
    if (!ok) continue;
    // Folder settings search only that folder's pages: no Global hits.
    const here = FOLDER_PAGES.has(e.page);
    if (scope === "folder" && !here) continue;
    hits.push({
      id: e.id, field: e.id, page: e.page, label: e.label, keyName: e.key, changed: e.changed, why,
      crumb: e.page === "setup" ? `Get started › ${e.section}` : `${f?.group ?? ""} › ${f?.item.label ?? e.page} › ${e.section}`,
      score: score + (scope === "folder" && here ? 15 : 0),
    });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 12);
}

