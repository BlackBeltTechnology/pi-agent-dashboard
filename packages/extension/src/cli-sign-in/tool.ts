/**
 * The agent's `cli_sign_in` tool. Registered at session start like `ask_user`.
 * See change: add-mid-turn-tool-oauth (D1).
 */
import { CLI_SIGN_IN_GH_SCOPES, CLI_SIGN_IN_TOOLS, type CliSignInOutcome } from "@blackbelt-technology/pi-dashboard-shared/cli-sign-in.js";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import type { CliSignInLink } from "./bridge-link.js";
import { parseRequest } from "./entries.js";

/** What the agent should do next; fixed text, never the tool's output. */
const NEXT: Record<CliSignInOutcome, string> = {
  signed_in: "Signed in. Continue, and run the command again.",
  already_signed_in: "The tool already has a working login. If a command still fails, signing in again will not help.",
  token_in_environment: "An environment variable holds a token that the tool uses instead of a login. Tell the user; signing in would change nothing.",
  tool_missing: "The tool is not installed on this computer.",
  in_progress: "Another sign-in is waiting, in this session or for this tool on this computer. Wait for it; do not start one yourself.",
  unanswerable: "Nobody can answer the sign-in card now. Tell the user what you need, and ask again when they reply.",
  refused: "The request was refused.",
  cancelled: "The user cancelled. Do not ask again unless they want it.",
  aborted: "The turn or the session ended.",
  expired: "Nobody finished the sign-in in time. The card lets the user ask for it again; do not repeat it by yourself.",
  start_timeout: "The tool's login did not start in time.",
  unexpected_output: "The tool's login printed something unknown, so it was stopped. Tell the user to sign in in a terminal.",
  port_in_use: "The port the tool needs for its login is taken by another program on this computer.",
  failed: "The sign-in did not work.",
};

const oneOf = (values: readonly string[]) => Type.Union(values.map((v) => Type.Literal(v)));

export function registerCliSignInTool(pi: ExtensionAPI, link: Pick<CliSignInLink, "signIn">): void {
  pi.registerTool({
    name: "cli_sign_in",
    label: "Sign in a tool",
    description:
      "Ask the user to sign a command-line tool in through a card in chat, and wait for the result. Runs the tool's own login on this computer; works also when the user is on a phone or another computer.",
    promptSnippet: "Sign a command-line tool in (gh, gcloud, npm, rclone, wrangler) through a card in chat",
    promptGuidelines: [
      "Use cli_sign_in when gh, gcloud, npm, rclone or wrangler reports that it is not signed in, or that gh lacks access such as `workflow`.",
      "NEVER run a login of these tools in the shell (`gh auth login`, `gcloud auth login`, `npm login`, `rclone config`, `wrangler login`): it waits for input nobody can give.",
      "Use tool='gcloud-adc' only when a program needs Google application default credentials. It replaces the one login all Google apps on this computer share.",
    ],
    parameters: Type.Object({
      tool: Type.Unsafe<string>({ ...oneOf(CLI_SIGN_IN_TOOLS), description: "The tool to sign in." }),
      scopes: Type.Optional(
        Type.Array(Type.Unsafe<string>(oneOf(CLI_SIGN_IN_GH_SCOPES)), { description: "gh only: extra access to ask for. Ask for the least that is needed." }),
      ),
      account: Type.Optional(Type.String({ description: "gcloud only: email address of the account to sign in." })),
      remote: Type.Optional(Type.String({ description: "rclone only, required there: name of the existing remote whose login to renew, without a colon." })),
    }),
    async execute(toolCallId: string, params: unknown, signal?: AbortSignal) {
      const request = parseRequest((params ?? {}) as Parameters<typeof parseRequest>[0]);
      const result = "error" in request ? { outcome: "refused" as const, message: request.error } : await link.signIn(request, signal, toolCallId);
      const details = { ...result, message: result.message ?? NEXT[result.outcome] };
      return { content: [{ type: "text" as const, text: JSON.stringify(details) }], details };
    },
  });
}
