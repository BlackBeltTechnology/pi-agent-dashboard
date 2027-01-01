#!/usr/bin/env node
/**
 * One fake login program that plays `gh`, `gcloud`, `npm`, `rclone`, `wrangler` and
 * `npx wrangler@4`, chosen by the name it is started under (a symlink). Output copies
 * what the real tools printed in the spike of change add-mid-turn-tool-oauth.
 *
 * State lives in `$FAKE_LOGIN_DIR` (default `~/.fake-login`):
 *   state.json   { [tool]: {...who is signed in}, mode: { [tool]: <mode> }, autoApproveMs, giveUpMs, stepDelayMs, deleteFails, setAccountFails, expired }
 *   calls.jsonl  one line per start: tool, args, cwd, PATH, pid and the names of set variables
 *   approve-<t>  the user approved on the provider's page (`gh`, `npm`)
 * Modes: silent | wrong-link | no-code | early-exit | stubborn | gives-up | prints-token | port-taken.
 * A pasted code is accepted when it starts with `4/good`.
 */
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import { homedir } from "node:os";
import { basename, join } from "node:path";

let tool = basename(process.argv[1]).replace(/\.\w+$/, "");
let args = process.argv.slice(2);
const startedAs = tool;
if (tool === "npx") {
  tool = "wrangler";
  args = args.slice(args.indexOf("wrangler@4") + 1);
}
const dir = process.env.FAKE_LOGIN_DIR ?? join(homedir(), ".fake-login");
mkdirSync(dir, { recursive: true });
const stateFile = join(dir, "state.json");
const load = () => (existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : {});
/** Two tools can finish at the same moment; the folder is the lock. */
const save = (change) => {
  const lock = `${stateFile}.lock`;
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      // Held for a few ms at most; an older one was left by a killed program.
      const age = Date.now() - (statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
      if (age > 2_000) rmSync(lock, { recursive: true, force: true });
      else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
  try {
    const s = load();
    change(s);
    const tmp = `${stateFile}.${process.pid}`;
    writeFileSync(tmp, JSON.stringify(s));
    renameSync(tmp, stateFile);
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
};
const line = args.join(" ");
const state = load();
appendFileSync(
  join(dir, "calls.jsonl"),
  `${JSON.stringify({ tool: startedAs, line: process.argv.slice(2).join(" "), cwd: process.cwd(), path: process.env.PATH, self: process.argv[1], pid: process.pid, env: Object.keys(process.env) })}\n`,
);

const out = (s) => process.stdout.write(`${s}\n`);
const err = (s) => process.stderr.write(`${s}\n`);
const exit = (code) => process.exit(code);
const forever = () => setInterval(() => {}, 1_000);
const has = (s) => line.startsWith(s);
const randomState = () => Math.random().toString(36).slice(2, 14);

/** Runs the mode of a login; true when it took over. */
function misbehave(login) {
  const mode = state.mode?.[login];
  if (mode === "silent") return !!forever();
  if (mode === "early-exit") {
    err("fatal: SECRET-RAW-OUTPUT");
    exit(3);
  }
  if (mode === "port-taken") {
    err("failed to start auth webserver: listen tcp 127.0.0.1: bind: address already in use");
    exit(1);
  }
  if (mode === "prints-token") err("token: ya29.SECRET-TOKEN");
  if (mode === "stubborn") {
    const child = spawn(process.execPath, ["-e", "process.on('SIGTERM',()=>{});process.stdout.write('up');setInterval(()=>{},1000)"], { stdio: ["ignore", "pipe", "ignore"] });
    child.stdout.once("data", () => writeFileSync(join(dir, "child.pid"), String(child.pid)));
  }
  if (mode === "gives-up") {
    setTimeout(() => {
      err(login === "gh" ? "failed to authenticate via web browser: context deadline exceeded" : "✘ [ERROR] Timed out waiting for authorization code, please try again.");
      exit(1);
    }, state.giveUpMs ?? 300);
  }
  return false;
}
const wrong = (login, link) => (state.mode?.[login] === "wrong-link" ? link.replace(/\/\/[^/]+/, "//evil.test") : link);

/** The provider's page: approved by a file, or after `autoApproveMs`. */
function whenApproved(login, done) {
  const started = Date.now();
  const timer = setInterval(() => {
    if (!existsSync(join(dir, `approve-${login}`)) && !(state.autoApproveMs && Date.now() - started > state.autoApproveMs)) return;
    clearInterval(timer);
    done();
  }, 25);
}

/** A tool's own local listener. A wrong state ends rclone, as in the real one. */
function listen({ host, port, path, localPath, link, expected, done }) {
  const server = http.createServer((req, res) => {
    appendFileSync(join(dir, "requests.log"), `${req.url}\n`);
    const url = new URL(req.url, "http://localhost");
    if (localPath && url.pathname === localPath) return res.writeHead(307, { Location: link }).end();
    if (url.pathname !== path) return res.writeHead(404).end();
    if (url.searchParams.get("state") !== expected) {
      res.writeHead(400).end();
      if (tool === "rclone") setTimeout(() => exit(1), 20);
      return;
    }
    res.writeHead(307, { Location: state.redirectTo ?? "https://welcome.example.test/" }).end(() => setTimeout(done, 20));
  });
  server.on("error", () => {
    err("bind: address already in use");
    exit(1);
  });
  return new Promise((r) => server.listen(port, host, r));
}

const readCode = (accept) => {
  let buf = "";
  process.stdin.setEncoding("utf8").on("data", (c) => {
    buf += c;
    if (!buf.includes("\n")) return;
    if (accept(buf.trim())) return;
    err("ERROR: (gcloud.auth.login) There was a problem with web authentication: invalid_grant");
    exit(1);
  });
};

if (tool === "gh") {
  if (has("auth status")) {
    const hosts = state.gh ? { "github.com": [{ state: "success", active: true, host: "github.com", login: state.gh.login, scopes: state.gh.scopes }] } : {};
    out(JSON.stringify({ hosts }));
    exit(0); // also when signed out, like the real one
  }
  if (!misbehave("gh")) {
    if (state.stepDelayMs) await new Promise((r) => setTimeout(r, state.stepDelayMs));
    if (state.mode?.gh !== "no-code") err("\n! First copy your one-time code: 8F4K-2QJT");
    err(`Open this URL to continue in your web browser: ${wrong("gh", "https://github.com/login/device")}`);
    whenApproved("gh", () => {
      const wanted = /--scopes (\S+)/.exec(line)?.[1].split(",") ?? [];
      save((s) => {
        const held = s.gh ? s.gh.scopes.split(", ") : ["gist", "read:org", "repo"];
        s.gh = { login: s.gh?.login ?? "dana-k", scopes: [...held, ...wanted].join(", ") };
      });
      err("✓ Authentication complete.");
      exit(0);
    });
  }
} else if (tool === "npm") {
  if (has("whoami")) {
    if (state.npm) out(state.npm);
    exit(state.npm ? 0 : 1);
  }
  if (!misbehave("npm")) {
    err("npm notice Log in on https://registry.npmjs.org/");
    out(`Login at:\n${wrong("npm", "https://www.npmjs.com/login?next=/login/cli/1")}`);
    whenApproved("npm", () => {
      save((s) => {
        s.npm = "dana-k";
      });
      out("Logged in on https://registry.npmjs.org/.");
      exit(0);
    });
  }
} else if (tool === "gcloud") {
  const confs = (s) => {
    s.configurations ??= { default: null };
    return s.configurations;
  };
  const active = (s) => process.env.CLOUDSDK_ACTIVE_CONFIG_NAME ?? s.activeConfiguration ?? "default";
  const LINK = (client) =>
    `https://accounts.google.com/o/oauth2/auth?response_type=code&client_id=${client}&redirect_uri=https%3A%2F%2Fsdk.cloud.google.com%2Fauthcode.html&state=${randomState()}`;
  if (has("config configurations create")) {
    save((s) => {
      confs(s)[args[3]] = null;
    });
    exit(0);
  }
  if (has("config configurations delete")) {
    if (state.deleteFails) exit(1);
    save((s) => {
      delete confs(s)[args[3]];
    });
    exit(0);
  }
  if (has("config get")) {
    const account = confs(state)[active(state)];
    out(account ?? "");
    if (!account) err("(unset)");
    exit(0);
  }
  if (has("config set account")) {
    if (state.setAccountFails) exit(1);
    save((s) => {
      confs(s)[active(s)] = args[3];
    });
    exit(0);
  }
  if (has("auth list")) {
    const current = confs(state)[active(state)];
    out(JSON.stringify((state.gcloud ?? []).map((account) => ({ account, status: account === current ? "ACTIVE" : "" }))));
    exit(0);
  }
  if (has("auth print-access-token")) {
    const ok = (state.gcloud ?? []).includes(args[2]) && !state.expired?.includes(args[2]);
    if (ok) out("ya29.SECRET-TOKEN");
    exit(ok ? 0 : 1);
  }
  if (has("auth application-default print-access-token")) {
    if (state.adc) out("ya29.SECRET-TOKEN");
    exit(state.adc ? 0 : 1);
  }
  const adc = has("auth application-default login");
  const login = adc ? "gcloud-adc" : "gcloud";
  if (!misbehave(login)) {
    err(`Go to the following link in your browser, and complete the sign-in prompts:\n\n    ${wrong(login, LINK(adc ? "adc" : "sdk"))}\n`);
    process.stdout.write("Once finished, enter the verification code provided in your browser: ");
    const named = args.find((a) => a.includes("@"));
    readCode((code) => {
      if (!code.startsWith("4/good")) return false;
      const account = code.split(":")[1] ?? named ?? "dana@northwind.dev";
      if (named && account !== named) return false;
      save((s) => {
        if (adc) s.adc = true;
        else {
          s.gcloud = [...new Set([...(s.gcloud ?? []), account])];
          confs(s)[active(s)] = account;
        }
      });
      err(adc ? "Credentials saved to file" : `You are now logged in as [${account}].`);
      exit(0);
    });
  }
} else if (tool === "rclone") {
  const remotes = state.remotes ?? { box1: "dropbox" };
  if (has("listremotes")) {
    out(JSON.stringify(Object.entries(remotes).map(([name, type]) => ({ name, type, source: "file", description: "" }))));
    exit(0);
  }
  if (has("about")) exit((state.rclone ?? []).includes(args[1].replace(/:$/, "")) ? 0 : 1);
  if (!misbehave("rclone")) {
    const port = Number(process.env.FAKE_RCLONE_PORT ?? 53682);
    const s = randomState();
    const host = { dropbox: "www.dropbox.com", onedrive: "login.microsoftonline.com", box: "account.box.com", drive: "accounts.google.com" }[remotes[args[2]]];
    await listen({
      host: "127.0.0.1",
      port,
      path: "/",
      localPath: "/auth",
      link: wrong("rclone", `https://${host}/oauth2/authorize?redirect_uri=http%3A%2F%2Flocalhost%3A${port}%2F&state=${s}`),
      expected: s,
      done: () => {
        save((st) => {
          st.rclone = [...(st.rclone ?? []), args[2]];
        });
        out('{"State": "", "Option": null, "Error": "", "Result": ""}');
        exit(0);
      },
    });
    err(`2027/01/01 10:35:15 NOTICE: Please go to the following link: http://127.0.0.1:${port}/auth?state=${s}`);
    err("2027/01/01 10:35:15 NOTICE: Waiting for code...");
  }
} else if (tool === "wrangler") {
  if (has("whoami")) {
    out(JSON.stringify(state.wrangler ? { loggedIn: true, email: state.wrangler } : { loggedIn: false }));
    exit(state.wrangler ? 0 : 1);
  }
  if (!misbehave("wrangler")) {
    const port = Number(process.env.FAKE_WRANGLER_PORT ?? 8976);
    const s = randomState();
    const link = `https://dash.cloudflare.com/oauth2/auth?response_type=code&redirect_uri=http%3A%2F%2Flocalhost%3A${port}%2Foauth%2Fcallback&state=${s}`;
    await listen({
      host: "::1",
      port,
      path: "/oauth/callback",
      expected: s,
      done: () => {
        save((st) => {
          st.wrangler = "dana@northwind.dev";
        });
        out("Successfully logged in.");
        exit(0);
      },
    });
    out(`Attempting to login via OAuth...\nVisit this link to authenticate: ${wrong("wrangler", link)}\n`);
  }
} else {
  err(`unknown tool ${tool}`);
  exit(127);
}
