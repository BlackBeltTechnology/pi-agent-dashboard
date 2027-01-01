/**
 * The fixed list of tools `cli_sign_in` can sign in, one entry each: how to see that
 * it is signed in, which login to start, what its output must contain, and who is
 * signed in afterwards. Adding a tool means adding an entry here and its host in the
 * shared link table. Output formats were recorded in design.md, "Spike".
 *
 * See change: add-mid-turn-tool-oauth (D1, D5, D6).
 */
import {
  CLI_SIGN_IN_GH_SCOPES,
  type CliSignInGhScope,
  type CliSignInKind,
  type CliSignInRemoteType,
  type CliSignInTool,
  ghScopesCovered,
  isCliSignInRemoteType,
  isCliSignInTool,
} from "@blackbelt-technology/pi-dashboard-shared/cli-sign-in.js";

export interface SignInRequest {
  tool: CliSignInTool;
  /** `gh` only. */
  scopes?: CliSignInGhScope[];
  /** `gcloud` only. */
  account?: string;
  /** `rclone` only. */
  remote?: string;
}

/** Runs one short command of the tool; `code` null when it did not finish in time. */
export type RunTool = (args: string[], env?: NodeJS.ProcessEnv) => Promise<{ code: number | null; stdout: string }>;

export interface SignedIn {
  account?: string;
}

export interface FoundStep {
  link: string;
  code?: string;
}

export interface ToolEntry {
  program: string;
  /** Used when `program` is not installed. */
  viaNpx?: string;
  kind: Exclude<CliSignInKind, "timed-out">;
  /** Environment variables the tool uses instead of a login. */
  tokenVariables: (request: SignInRequest) => RegExp;
  /** Null when a login is needed. Commands that print a token are judged by their exit code only. */
  signedIn: (run: RunTool, request: SignInRequest) => Promise<SignedIn | null>;
  loginArgs: (request: SignInRequest, now: SignedIn | null) => string[];
  /** The step in the output so far; "unexpected" when it can no longer become one. Only finished lines count. */
  findStep: (stdout: string, stderr: string) => FoundStep | "unexpected" | undefined;
  /** The tool stops waiting by itself after this time. */
  ownLimitMs?: number;
  /** Printed when the tool stops waiting by itself. */
  gaveUp?: RegExp;
  /** Runs under a temporary gcloud configuration, which tells who signed in. */
  temporaryConfiguration?: boolean;
  /** Prints an address on its own computer that leads to the provider. */
  localLink?: boolean;
}

const NPM_REGISTRY = "--registry=https://registry.npmjs.org/";

/** Links that are followed by white space: a link cut in the middle of a chunk is not taken. */
const links = (text: string): string[] => text.match(/https?:\/\/[^\s"'<>]+(?=\s)/g) ?? [];
const loginLink = (text: string): FoundStep | undefined => {
  const link = links(text).find((l) => l.includes("redirect_uri="));
  return link ? { link } : undefined;
};

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const gh: ToolEntry = {
  program: "gh",
  kind: "code",
  tokenVariables: () => /^(GH_TOKEN|GITHUB_TOKEN)$/,
  async signedIn(run, { scopes = [] }) {
    // Exits 0 when signed out: only the JSON tells.
    const { stdout } = await run(["auth", "status", "--json", "hosts"]);
    const hosts = (parse(stdout) as { hosts?: Record<string, { state?: string; active?: boolean; login?: string; scopes?: string }[]> } | undefined)?.hosts;
    const active = hosts?.["github.com"]?.find((a) => a.active && a.state === "success");
    if (!active || !ghScopesCovered((active.scopes ?? "").split(/,\s*/), scopes)) return null;
    return active.login ? { account: active.login } : {};
  },
  loginArgs: ({ scopes = [] }, now) =>
    now
      ? ["auth", "refresh", "--hostname", "github.com", "--scopes", scopes.join(","), "--clipboard=false"]
      : [
          ...["auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web", "--skip-ssh-key", "--clipboard=false"],
          ...(scopes.length > 0 ? ["--scopes", scopes.join(",")] : []),
        ],
  findStep(stdout, stderr) {
    const text = `${stdout}\n${stderr}`;
    const link = links(text)[0];
    if (!link) return undefined;
    const code = /\b[0-9A-Z]{4}-[0-9A-Z]{4}\b/.exec(text)?.[0];
    return code ? { link, code } : "unexpected"; // the code always comes before the link
  },
  gaveUp: /context deadline exceeded/,
};

const gcloud: ToolEntry = {
  program: "gcloud",
  kind: "pasted-code",
  tokenVariables: () => /^CLOUDSDK_AUTH_(ACCESS_TOKEN|ACCESS_TOKEN_FILE|CREDENTIAL_FILE_OVERRIDE)$/,
  async signedIn(run, { account }) {
    const listed = parse((await run(["auth", "list", "--format=json"])).stdout);
    const accounts = (Array.isArray(listed) ? listed : []) as { account?: string; status?: string }[];
    const candidates = accounts
      .filter((a) => typeof a.account === "string" && (!account || a.account.toLowerCase() === account.toLowerCase()))
      .sort((a, b) => Number(b.status === "ACTIVE") - Number(a.status === "ACTIVE"))
      .slice(0, 5);
    for (const a of candidates) {
      if ((await run(["auth", "print-access-token", a.account as string])).code === 0) return { account: a.account as string };
    }
    return null;
  },
  loginArgs: ({ account }) => ["auth", "login", ...(account ? [account] : []), "--force", "--no-launch-browser"],
  findStep: (_stdout, stderr) => loginLink(stderr),
  temporaryConfiguration: true,
};

const gcloudAdc: ToolEntry = {
  program: "gcloud",
  kind: "pasted-code",
  // Google's libraries would ignore the new login.
  tokenVariables: () => /^GOOGLE_APPLICATION_CREDENTIALS$/,
  async signedIn(run) {
    return (await run(["auth", "application-default", "print-access-token"])).code === 0 ? {} : null;
  },
  loginArgs: () => ["auth", "application-default", "login", "--no-launch-browser"],
  findStep: (_stdout, stderr) => loginLink(stderr),
};

const npm: ToolEntry = {
  program: "npm",
  kind: "link",
  tokenVariables: () => /^npm_config_\/\/registry\.npmjs\.org\/:_authToken$/i,
  async signedIn(run) {
    const { code, stdout } = await run(["whoami", NPM_REGISTRY]);
    const account = stdout.trim();
    return code === 0 && account ? { account } : null;
  },
  loginArgs: () => ["login", "--auth-type=web", NPM_REGISTRY],
  // Notices with other links go to stderr.
  findStep: (stdout) => {
    const link = links(stdout)[0];
    return link ? { link } : undefined;
  },
};

const rclone: ToolEntry = {
  program: "rclone",
  kind: "pasted-address",
  tokenVariables: ({ remote = "" }) => new RegExp(`^RCLONE_CONFIG_${remote.replace(/[^\w]/g, "_")}_TOKEN$`, "i"),
  async signedIn(run, { remote }) {
    const { code } = await run(["about", `${remote}:`, "--ask-password=false"]);
    return code === 0 ? { account: remote as string } : null;
  },
  loginArgs: ({ remote }) => [
    ...["config", "update", remote as string, "config_refresh_token=true", "config_is_local=true", "config_auth_no_browser=true"],
    ...["--non-interactive", "--ask-password=false"],
  ],
  findStep(_stdout, stderr) {
    const link = links(stderr).find((l) => l.includes("/auth?state="));
    return link ? { link } : undefined;
  },
  localLink: true,
};

const wrangler: ToolEntry = {
  program: "wrangler",
  viaNpx: "wrangler@4",
  kind: "pasted-address",
  tokenVariables: () => /^(CLOUDFLARE_API_TOKEN|CLOUDFLARE_API_KEY|CF_API_TOKEN|CF_API_KEY)$/,
  async signedIn(run) {
    const who = parse((await run(["whoami", "--json"])).stdout) as { loggedIn?: boolean; email?: string } | undefined;
    if (!who?.loggedIn) return null;
    return who.email ? { account: who.email } : {};
  },
  loginArgs: () => ["login", "--browser=false"],
  findStep: (stdout) => loginLink(stdout),
  ownLimitMs: 120_000,
  gaveUp: /Timed out waiting for authorization code/,
};

export const ENTRIES: Record<CliSignInTool, ToolEntry> = { gh, gcloud, "gcloud-adc": gcloudAdc, npm, rclone, wrangler };

/** The npm registry also serves `npx`, so it is pinned there too. */
export const npxArgs = (spec: string): string[] => ["--yes", NPM_REGISTRY, spec];

const EMAIL = /^[A-Za-z0-9][\w.+-]*@[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}$/;
const REMOTE = /^[\w][\w .+@-]*$/;

const isScopeList = (v: unknown): v is CliSignInGhScope[] => Array.isArray(v) && v.every((s) => (CLI_SIGN_IN_GH_SCOPES as readonly unknown[]).includes(s));
const matches = (v: unknown, rule: RegExp, max: number): v is string => typeof v === "string" && v.length <= max && rule.test(v);

/** Which tool each extra argument belongs to, and its rule. */
const ARGUMENTS = [
  { name: "scopes", tool: "gh", ok: isScopeList, error: `\`scopes\` is only for gh; supported: ${CLI_SIGN_IN_GH_SCOPES.join(", ")}.` },
  { name: "account", tool: "gcloud", ok: (v: unknown) => matches(v, EMAIL, 254), error: "`account` is only for gcloud and must be an email address." },
  { name: "remote", tool: "rclone", ok: (v: unknown) => matches(v, REMOTE, 128), error: "`remote` is only for rclone: the remote's name without a colon." },
] as const;

/** The agent's arguments against a closed rule; nothing else ever reaches a command line or the card. */
export function parseRequest(raw: { tool?: unknown; scopes?: unknown; account?: unknown; remote?: unknown }): SignInRequest | { error: string } {
  const { tool, account, remote } = raw;
  if (!isCliSignInTool(tool)) return { error: "This tool cannot be signed in from chat." };
  const wrong = ARGUMENTS.find((a) => raw[a.name] !== undefined && !(a.tool === tool && a.ok(raw[a.name])));
  if (wrong) return { error: wrong.error };
  if (tool === "rclone" && remote === undefined) return { error: "rclone needs `remote`, the name of an existing remote." };
  const scopes = isScopeList(raw.scopes) ? [...new Set(raw.scopes)] : [];
  return {
    tool,
    ...(scopes.length > 0 ? { scopes } : {}),
    ...(account ? { account: account as string } : {}),
    ...(remote ? { remote: remote as string } : {}),
  };
}

/** The type of an existing remote; undefined when it is missing or cannot be renewed. `listremotes` prints no secrets. */
export async function remoteTypeOf(run: RunTool, remote: string): Promise<CliSignInRemoteType | undefined> {
  const listed = parse((await run(["listremotes", "--json", "--ask-password=false"])).stdout);
  const type = (Array.isArray(listed) ? (listed as { name?: string; type?: string }[]) : []).find((r) => r.name?.replace(/:$/, "") === remote)?.type;
  return isCliSignInRemoteType(type) ? type : undefined;
}
