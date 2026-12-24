/**
 * One short system-prompt section naming the command-line tools (rg, fd, jq, uv)
 * runnable in this session, with the trap that matters: rg and fd skip hidden and
 * ignored files.
 *
 * The tools are looked up once per `session_start`, so the text is identical from
 * turn to turn (a changing prompt would lose the provider's prompt cache). Written
 * into the structured section `cli_tools`, like `dashboard_session` in
 * dashboard-context-injector.ts, and never returned as `{ systemPrompt }`.
 *
 * See change: bundle-agent-cli-tools (design D7).
 */
import { accessSync, constants, statSync } from "node:fs";
import path from "node:path";
import { resolvePiAgentDir } from "@blackbelt-technology/pi-dashboard-shared/dashboard-paths.js";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const SECTION_NAME = "cli_tools";
const TOOLS = ["rg", "fd", "jq", "uv"] as const;
export type CliTool = (typeof TOOLS)[number];

/** The slice of pi's system-prompt options read and written here. */
type PromptOptionsLike = { selectedTools?: string[]; hiddenTools?: string[]; sections?: Record<string, string> };

function isRunnable(file: string): boolean {
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return false;
  try {
    accessSync(file, constants.X_OK); // on Windows only existence; the name has an executable extension
    return true;
  } catch {
    return false;
  }
}

/** The tools pi's shell would find: the `bin` folder of pi's agent directory, then PATH. */
export function findCliTools(): CliTool[] {
  const isWin = process.platform === "win32";
  const suffixes = isWin ? (process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";") : [""];
  const dirs = [path.join(resolvePiAgentDir(), "bin"), ...(process.env.PATH ?? "").split(path.delimiter).filter(Boolean)];
  return TOOLS.filter((tool) => dirs.some((dir) => suffixes.some((suffix) => isRunnable(path.join(dir, tool + suffix)))));
}

/** Section text for the tools present, or undefined when there is none. */
export function buildCliToolsSection(tools: readonly CliTool[]): string | undefined {
  if (tools.length === 0) return undefined;
  const has = (tool: CliTool) => tools.includes(tool);
  const sentences = [`Command-line tools available in the shell: ${tools.join(", ")}.`];
  const searchers = [
    ...(has("rg") ? [{ name: "rg", complete: "`rg --hidden --no-ignore`" }] : []),
    ...(has("fd") ? [{ name: "fd", complete: "`fd -HI`" }] : []),
  ];
  if (searchers.length > 0) {
    sentences.push(
      `${searchers.map((s) => s.name).join(" and ")} ${searchers.length > 1 ? "skip" : "skips"} hidden and gitignored files; ` +
        `for a complete search use ${searchers.map((s) => s.complete).join(" or ")}.`,
    );
  }
  if (has("uv")) {
    sentences.push("Run Python with extra packages via `uv run --with <pkg> script.py`; the first use may download Python.");
  }
  return sentences.join(" ");
}

/** Whether the turn offers the agent a shell tool. */
function hasShellTool({ selectedTools = [], hiddenTools = [] }: PromptOptionsLike): boolean {
  return ["bash", "powershell"].some((tool) => selectedTools.includes(tool) && !hiddenTools.includes(tool));
}

export function registerCliToolsPrompt(pi: ExtensionAPI, isActive: () => boolean, find: () => CliTool[] = findCliTools): void {
  let section: string | undefined;
  pi.on("session_start", () => {
    if (!isActive()) return;
    try {
      section = buildCliToolsSection(find());
    } catch {
      section = undefined; // the section is optional; never disturb the session
    }
  });
  pi.on("before_agent_start", (event: unknown) => {
    const opts = (event as { systemPromptOptions?: PromptOptionsLike } | undefined)?.systemPromptOptions;
    if (!isActive() || !section || !opts || typeof opts !== "object" || !hasShellTool(opts)) return undefined;
    opts.sections ??= {};
    opts.sections[SECTION_NAME] = section;
    return undefined;
  });
}
