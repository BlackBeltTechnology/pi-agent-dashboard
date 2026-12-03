// Shared settings SEARCH INDEX (helper module, NOT a mock): every field's label, description,
// section, config key and keywords, plus the Get started steps. Default index of the rail search in
// `settings-next.tsx`, so every settings mock searches descriptions, not just page names
// (e.g. "qr code" -> Devices › Pair a device and Get started › Pair your phone).
// Moved from mock settings-search. See change: redesign-settings-ux-and-onboarding (audit F18).
import { ADDON_PAGES, findItem, NEXT_GROUPS, type SearchHit } from "./settings-next.tsx";

export type FType = "toggle" | "number" | "select" | "text" | "action";
export interface Entry {
  id: string; page: string; section: string; label: string; hint: string; key?: string; type: FType;
  scope: "global" | "both"; kw: string[]; changed?: boolean; aff?: boolean; value?: string | number | boolean; options?: string[];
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
  E("setup-phone", "setup", "Pair your phone", "Pair your phone", "Scan the QR code on the same Wi-Fi, then type the 6 digits.", undefined, "action", "global", ["qr", "mobile", "iphone", "android", "pair"]),
  // Workspace ▸ Appearance
  E("theme", "appearance", "Look", "Theme", "Light, dark or follow your computer.", "ui.theme", "select", "global", ["dark mode", "light mode", "colour", "palette"], { options: ["System", "Dark", "Light"] }),
  E("palette", "appearance", "Look", "Colour palette", "Nine palettes, for example Nord or Solarized.", "ui.palette", "select", "global", ["nord", "theme", "colour"], { options: ["Base", "Nord", "Solarized"] }),
  E("language", "appearance", "Language", "Language", "The language of menus and buttons.", "ui.language", "select", "global", ["locale", "translation"], { options: ["English", "Deutsch", "Magyar"] }),
  E("pwa-name", "appearance", "Language", "App name on home screen", "The name shown when you add the dashboard to a phone home screen.", "pwa.displayName", "text", "global", ["pwa", "install", "icon"]),
  // Workspace ▸ Chat
  E("token-stats", "chat", "Message elements", "Token and cost line", "Token counts and cost under each answer.", "display.tokenStats", "toggle", "global", ["usage", "price"], { value: true }),
  E("context-bar", "chat", "Message elements", "Context usage bar", "How full the model's context window is.", "display.contextBar", "toggle", "global", ["window", "tokens"], { value: true, changed: true }),
  E("reasoning", "chat", "Reasoning", "Reasoning blocks", "Show the model's thinking above its answer.", "display.reasoning", "toggle", "global", ["thinking", "chain of thought"], { value: true, changed: true }),
  E("reasoning-collapse", "chat", "Reasoning", "Fold reasoning when the answer arrives", "Keeps long thinking out of the way.", "display.reasoningCollapse", "toggle", "global", ["auto-collapse", "fold"], { value: true }),
  E("tool-groups", "chat", "Tool calls", "Keep tool groups collapsed", "Show one line per tool call until you open it.", "display.toolGroupsCollapsed", "toggle", "global", ["compact", "fold"], { value: false }),
  E("fluid-motion", "chat", "Message elements", "Smooth chat motion", "Animate new messages. Turn off if it feels slow.", "display.fluidMotion", "toggle", "global", ["animation", "reduce motion"], { value: true }),
  E("large-file", "chat", "Files", "Large-file limit in the editor", "Files bigger than this open read-only.", "editor.largeFileKb", "number", "global", ["editor", "size"], { value: 512 }),
  // Workspace ▸ Session cards (folder-overridable)
  E("card-context", "session-cards", "Card sections", "Context bar", "Show how full the context window is on the card.", "cardSections.contextBar", "select", "both", ["card", "tokens", "usage"], { options: ["Default", "Show", "Hide"] }),
  E("card-openspec", "session-cards", "Card sections", "OpenSpec lifecycle", "Show the proposal stage on the card.", "cardSections.openspec", "select", "both", ["card", "spec"], { options: ["Default", "Show", "Hide"] }),
  E("card-process", "session-cards", "Card sections", "Process line", "Show the process id and uptime on the card.", "cardSections.process", "select", "both", ["card", "pid"], { options: ["Default", "Show", "Hide"] }),
  E("card-tags", "session-cards", "Card sections", "Tags", "Show session tags on the card.", "cardSections.tags", "select", "both", ["card", "label"], { options: ["Default", "Show", "Hide"] }),
  // Workspace ▸ Sessions
  E("strategy", "sessions", "New sessions", "How new sessions start", "Headless, or inside a tmux window you can attach to.", "spawnStrategy", "select", "both", ["tmux", "headless", "spawn", "session strategy"], { options: ["Headless", "tmux"], aff: true }),
  E("auto-init", "sessions", "Worktrees", "Set up new worktrees automatically", "Runs the project's setup script when a worktree is created.", "worktree.autoInit", "toggle", "both", ["git", "branch", "worktree"], { value: true, aff: true }),
  E("archive-after", "sessions", "Session list", "Archive finished sessions after (days)", "Old sessions move out of the list but are never deleted.", "archive.afterDays", "number", "both", ["cleanup", "hide"], { value: 7, aff: true }),
  E("completed-first", "sessions", "Session list", "Show completed sessions first", "Sorts finished sessions to the top of each folder.", "sessionList.completedFirst", "toggle", "global", ["order", "sort"], { value: false }),
  E("retry", "sessions", "Reliability", "Retry when the model is overloaded", "Waits and tries again after a 429 or 529 answer.", "retry.enabled", "toggle", "global", ["429", "rate limit", "backoff"], { value: true }),
  E("ask-timeout", "sessions", "Reliability", "How long pi waits for your answer (seconds)", "After this, a question from the agent is cancelled.", "askUser.timeoutSec", "number", "both", ["ask_user", "question", "wait"], { value: 600 }),
  E("push", "sessions", "Notifications", "Push notifications", "Tell your phone when a session needs you.", "notifications.push", "toggle", "global", ["phone", "alert"], { value: false }),
  E("session-heap", "sessions", "Advanced", "Memory limit per session (MB)", "Stops a runaway session before it uses all your RAM.", "session.heapMb", "number", "global", ["heap", "memory", "oom", "max-old-space-size"], { value: 2048 }),
  E("git-path", "sessions", "Advanced", "Path to git on Windows", "Only needed when git is not on your PATH.", "windows.gitPath", "text", "global", ["windows", "git.exe"]),
  // Workspace ▸ Agent instructions
  E("agents-md", "agent-instructions", "Instruction files", "AGENTS.md", "Rules pi reads at the start of every session in this folder.", "./AGENTS.md", "action", "both", ["rules", "system prompt", "guidelines"]),
  // Models
  E("anthropic-key", "providers", "Connected providers", "Anthropic API key", "Lets pi call Claude models. Tested when you save it.", "providers.anthropic.apiKey", "text", "global", ["claude", "token", "secret", "credential"]),
  E("openai-key", "providers", "Connected providers", "OpenAI API key", "Lets pi call GPT models. Tested when you save it.", "providers.openai.apiKey", "text", "global", ["gpt", "token", "secret"]),
  E("add-provider", "providers", "Connected providers", "Add a provider", "Anthropic, OpenAI, Google Gemini, OpenRouter, Ollama and more.", undefined, "action", "global", ["connect", "login", "oauth"]),
  E("default-model", "default-model", "Default model", "Default model", "Used by every new session unless a role or folder says otherwise.", "defaultModel", "select", "global", ["llm", "claude", "sonnet"], { options: ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"] }),
  E("thinking", "default-model", "Default model", "Thinking level", "How hard the model thinks before it answers.", "defaultThinkingLevel", "select", "global", ["reasoning", "effort"], { options: ["off", "low", "medium", "high"] }),
  E("roles", "default-model", "Roles", "Model roles", "Name a model for planning, coding, review and fast jobs.", "roles", "action", "global", ["planning", "preset"]),
  E("proxy-keys", "model-proxy", "Access", "Proxy keys", "Keys other tools use to call pi's model proxy. Not your provider keys.", "proxy.keys", "action", "global", ["api proxy", "openai compatible"]),
  E("proxy-port", "model-proxy", "Access", "Second proxy port", "Also answer on this port for tools that expect it.", "proxy.secondPort", "number", "global", ["listen", "port"], { value: 4000 }),
  // Security & access
  E("preset", "security-overview", "Who can open the dashboard", "Access preset", "Only this computer, this Wi-Fi, or from anywhere. Sets the options below together.", "security.preset", "select", "global", ["lan", "tunnel", "remote"], { options: ["Only this computer", "Phone on my Wi-Fi", "From anywhere"] }),
  E("listen", "security-overview", "Advanced", "Network address to listen on", "127.0.0.1 keeps the dashboard private to this computer.", "bindHost", "text", "global", ["bind", "lan", "0.0.0.0", "address", "port", "interface"], { value: "127.0.0.1" }),
  E("allowed-hosts", "security-overview", "Advanced", "Allowed hostnames", "Requests for any other name are refused. Stops DNS-rebinding attacks.", "security.allowedHosts", "text", "global", ["host header", "dns rebinding"]),
  E("bypass-hosts", "security-overview", "Advanced", "Hosts that skip sign-in", "These hostnames never ask for a login. Leave empty unless you run a trusted proxy.", "auth.bypassHosts", "text", "global", ["allowlist", "trusted", "login", "password"]),
  E("csp", "security-overview", "Advanced", "Content security policy", "Limits what the dashboard page may load. Change only with a reason.", "security.csp", "select", "global", ["trusted types", "csp"], { options: ["Strict", "Relaxed"] }),
  E("tunnel", "remote-access", "Tunnel", "Reach the dashboard from anywhere", "Opens a private zrok tunnel. Needs sign-in to be on.", "tunnel.enabled", "toggle", "global", ["gateway", "zrok", "public url", "remote access", "watchdog"], { value: false }),
  E("watchdog", "remote-access", "Tunnel", "Reconnect the tunnel if it drops", "Checks the tunnel and restarts it when it stops answering.", "tunnel.watchdog", "toggle", "global", ["tunnel", "reconnect"], { value: true }),
  E("probe", "remote-access", "Tunnel", "Check the tunnel every (seconds)", "How often pi tests that the tunnel still answers.", "tunnel.probeIntervalSec", "number", "global", ["tunnel", "health check"], { value: 30 }),
  E("oauth", "remote-access", "Sign-in", "Sign-in providers", "Google or GitHub accounts that may sign in.", "auth.providers", "action", "global", ["oauth", "login", "sso"]),
  E("allowed-users", "remote-access", "Sign-in", "People who may sign in", "One email or username per line.", "auth.allowedUsers", "text", "global", ["allowlist", "users", "email"]),
  E("bypass-urls", "remote-access", "Advanced", "Paths that skip sign-in", "For webhooks. Each path prefix is open to everyone.", "auth.bypassUrls", "text", "global", ["webhook", "prefix"]),
  E("pair", "devices", "Pair a device", "Pair a device", "Shows a QR code and a 6-digit code for your phone.", undefined, "action", "global", ["phone", "qr", "mobile", "code"]),
  E("paired", "devices", "Paired devices", "Paired devices", "Dana's MacBook and Dana's iPhone. Unpair one to sign it out.", "devices.paired", "action", "global", ["unpair", "revoke"]),
  E("trust-mode", "devices", "Networks", "Trust mode for other networks", "Pair requires a code from every new device. Enforce is the safe default.", "security.trustMode", "select", "global", ["trusted networks", "enforce", "pair"], { options: ["Pair", "Enforce"] }),
  E("yolo", "folder-access", "Stop asking", "Stop asking in this folder (YOLO)", "Skips file prompts for a set time. A countdown shows while it is on.", "access.yolo", "toggle", "both", ["permission", "prompt", "timer"], { value: false }),
  E("trust-mirror", "folder-access", "Folder trust", "Let this folder's extensions start automatically", "They run code with your permissions. Off unless you trust the folder.", "access.piTrustMirror", "toggle", "both", ["mcp", "extension", "trust"], { value: false }),
  E("grants", "folder-access", "Allowed folders", "Folders pi may change", "~/code/pi-agent-dashboard and below. Remove a row to take it back.", "access.grants", "action", "both", ["grant", "path", "allow"]),
  E("vault", "secrets", "Vault", "Saved accounts and variables", "Passwords and tokens pi can hand to a session. Stored encrypted.", "vault", "action", "global", ["credentials", "env", "token"]),
  E("sudo", "secrets", "Sudo", "Remember sudo for (hours)", "After you type the password once, it is kept for this long.", "sudo.graceHours", "number", "global", ["password", "grace"], { value: 1 }),
  E("servers", "other-dashboards", "Known servers", "Other dashboards", "Dashboards on other machines you can open from here.", "remoteServers", "action", "global", ["peer", "remote servers", "discovery"]),
  // Extend
  E("addon-review", "add-ons", "Installed", "pi-dashboard-code-review-toolkit", "Adds the /review prompt and the CodeRabbit gate.", undefined, "toggle", "both", ["review", "coderabbit", "lint"], { value: true }),
  E("skill-review", "library", "Skills", "review-code", "Skill: a careful inline review of the current diff.", undefined, "action", "both", ["review", "critique", "skill"]),
  E("skill-code-review", "library", "Skills", "code-review", "Skill: runs CodeRabbit before you ship.", undefined, "action", "both", ["review", "coderabbit"]),
  E("openspec-on", "openspec", "Background checks", "Watch OpenSpec changes", "Looks for new proposals and task progress.", "openspec.enabled", "toggle", "global", ["proposal", "spec"], { value: true }),
  E("openspec-poll", "openspec", "Advanced", "Check every (seconds)", "Lower is fresher but uses more CPU.", "openspec.pollIntervalSeconds", "number", "global", ["poll", "slow tick", "refresh"], { value: 30 }),
  // System
  E("retry-pi", "pi", "Network", "Retry on overload", "pi's own retry for model errors, separate from the dashboard's.", "retry.enabled", "toggle", "global", ["429", "backoff"], { value: true }),
  E("images", "pi", "Terminal", "Show images in the terminal", "Only for terminals that can draw pictures.", "terminal.images", "toggle", "global", ["picture", "screenshot"], { value: true }),
  E("http-port", "server", "Ports", "Dashboard port", "The address you open in a browser. Restart to change it.", "port", "number", "global", ["listen", "http", "address"], { value: 8000 }),
  E("pi-port", "server", "Ports", "pi connection port", "How pi sessions reach the dashboard.", "piPort", "number", "global", ["bridge", "websocket", "gateway"], { value: 9999 }),
  E("auto-shutdown", "server", "Idle", "Stop the server when idle", "Quits after no sessions for a while.", "autoShutdown", "toggle", "global", ["exit", "idle"], { value: false }),
  E("server-heap", "server", "Memory", "Server memory limit (MB)", "The server restarts if it grows past this.", "server.heapMb", "number", "global", ["heap", "ram", "oom", "max-old-space-size"], { value: 4096 }),
  E("replay", "server", "Memory", "Events kept per session", "Older events are dropped from memory, never from disk.", "maxReplayEvents", "number", "global", ["history", "buffer", "memory"], { value: 5000 }),
  E("build-reload", "developer", "Build", "Rebuild on reload", "Runs the Vite build when you reload sessions.", "dev.buildOnReload", "toggle", "global", ["vite"], { value: false }),
  E("plugin-internals", "developer", "Debugging", "Show plugin internals", "Adds hidden diagnostics to plugin pages.", "dev.pluginInternals", "toggle", "global", ["debug"], { value: false }),
  E("fixtures", "developer", "Debugging", "Show test fixtures", "Lists the demo plugin pages used by tests.", "dev.showFixtures", "toggle", "global", ["demo"], { value: false }),
  // Add-on settings pages
  E("ctx-window", "p-context-mode", "Search", "Search window (ms)", "Searches closer together than this are batched.", "search.windowMs", "number", "global", ["throttle", "rate limit"], { value: 60000 }),
  E("discord-token", "p-discord", "Bot", "Discord bot token", "Lets pi post in your Discord server.", "discord.botToken", "text", "global", ["bot", "secret"]),
  E("mcp-timeout", "p-mcp", "Servers", "MCP start timeout (seconds)", "How long a server may take to start.", "mcp.startTimeoutSec", "number", "global", ["mcp", "model context protocol"], { value: 30 }),
  E("quota-refresh", "p-quota", "Refresh", "Refresh quota every (minutes)", "How often provider usage is read.", "quota.refreshMin", "number", "global", ["usage", "limit"], { value: 5 }),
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
  const hits: (SearchHit & { score: number; aff: boolean })[] = [];
  const pages = [...NEXT_GROUPS.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label }))), ...ADDON_PAGES.map((i) => ({ ...i, group: "Add-on settings" }))];
  for (const p of pages) {
    if (scope === "folder" && !p.folder) continue;
    if (terms.every((t) => norm(p.label).includes(t) || norm(p.group).includes(t)))
      hits.push({ id: `page-${p.id}`, page: p.id, label: p.label, crumb: `${p.group} › ${p.label}`, why: "page", score: 40 + (norm(p.label).startsWith(terms[0]) ? 10 : 0), aff: false });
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
    const here = FOLDER_PAGES.has(e.page);
    if (scope === "folder" && !here && !e.aff) continue;
    const aff = scope === "folder" && !here;
    hits.push({
      id: e.id, field: e.id, page: e.page, label: e.label, keyName: e.key, changed: e.changed, why, aff,
      crumb: e.page === "setup" ? `Get started › ${e.section}` : `${aff ? "Global" : f?.group ?? ""} › ${f?.item.label ?? e.page} › ${e.section}`,
      score: score + (scope === "folder" && here ? 15 : 0),
    });
  }
  return hits.sort((a, b) => Number(a.aff) - Number(b.aff) || b.score - a.score).slice(0, 12);
}

