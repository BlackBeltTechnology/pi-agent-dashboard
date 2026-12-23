/** `R` of the test plan: a repository set up by `initTickets`, its bare `origin`, a private `HOME`, tickets on demand. */
import { execFile, execFileSync, spawnSync } from "node:child_process"; // ban:child_process-ok (test fixture: real git repositories)
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterEach, expect } from "vitest";
import { parse, stringify } from "yaml";
import { TicketError } from "../src/api/errors.js";
import { initTicketsWith } from "../src/api/init.js";
import { openTicketsWith } from "../src/api/open.js";
import type { Identity, OpenOptions, TicketErrorCode, Tickets } from "../src/api/types.js";
import { type Event, eventId, folder, type Json, type TicketSpec } from "../src/format/__tests__/helpers/fixture.js";
import { getSchema } from "../src/format/index.js";
import { type FakeSeams, fakeSeams, type SeamOverrides } from "./fakes.js";

/** The test-owned `config.yaml`, so that no case depends on the wording of the template. */
export function testConfig(edit: (config: Json) => void = () => {}): Json {
  const config = parse(readFileSync(new URL("../templates/config.yaml", import.meta.url), "utf8")) as Json;
  Object.assign(config, {
    types: ["Task", "Bug", "Epic"],
    priorities: ["High", "Medium", "Low"],
    resolutions: ["Fixed", "Obsolete"],
    people: { "Levente Kiss": ["levente"], "Anna Szabó": ["anna"] },
    modules: ["judo-tatami", "judo-core"],
    comment_themes: [
      { theme: "decision", pattern: "decided" },
      { theme: "resolution", pattern: "resolved" },
    ],
  });
  edit(config);
  return config;
}

export interface Seed extends Omit<TicketSpec, "events" | "static"> {
  status?: string;
  resolution?: string;
  assignee?: string;
  /** Direction → targets; the other side is not written. */
  links?: Record<string, (string | { key: string; url: string })[]>;
  /** Status of the `create` event. */
  initial?: string;
  /** Added to the `create` event, for example `{ src: "jira" }`. */
  create?: object;
  /** More events after the seeded ones; `ts` and `id` are filled in. */
  events?: Event[];
  static?: Record<string, string | null>;
}

const SEEDED = Date.parse("2026-12-01T09:00:00Z");
let serial = 1000;

/** Events that bring a ticket to a state, one minute apart. */
export function seedEvents({ status = "todo", resolution, assignee, links = {}, initial = "backlog", create = {}, events = [] }: Seed): Event[] {
  const all: Event[] = [
    { op: "create", status: initial, ...create },
    ...(assignee ? [{ op: "assign", assignee }] : []),
    ...(status === initial ? [] : [{ op: "move", from: initial, to: status, ...(resolution ? { resolution } : {}) }]),
    ...Object.entries(links).flatMap(([rel, targets]) => targets.map((t) => ({ op: "link", rel, ...(typeof t === "string" ? { key: t } : t) }))),
    ...events,
  ];
  return all.map((event, i) => ({ id: eventId(serial++), ts: `${new Date(SEEDED + i * 60_000).toISOString().slice(0, 19)}Z`, actor: "Levente Kiss", ...event }));
}

/** One line of an `events.jsonl`, as a hand or another tool would add it. */
export const event = (fields: Event): string =>
  `${JSON.stringify({ id: eventId(serial++), ts: "2026-12-02T09:00:00Z", actor: "Levente Kiss", ...fields })}\n`;

const worlds: World[] = [];
afterEach(() => {
  for (const world of worlds.splice(0)) world.remove();
});

const sha = (data: Uint8Array | string): string => createHash("sha256").update(data).digest("hex");

export class World {
  /** Holds the repository, its origin and `HOME`. */
  readonly base = realpathSync(mkdtempSync(join(tmpdir(), "tix-api-")));
  readonly root = join(this.base, "repo");
  readonly home = join(this.base, "home");
  config: Json = testConfig();
  schemas: Record<string, Json> = {};
  /** `PATH` of every `git` the tests or the API start. */
  searchPath = process.env.PATH ?? "";
  extraEnv: Record<string, string> = {};

  constructor() {
    worlds.push(this);
    mkdirSync(this.home, { recursive: true });
  }

  /** A repository with tickets, one commit, `origin/develop` and `origin/HEAD`. */
  static async create(seeds: Record<string, Seed> = {}, { config, origin = true }: { config?: (c: Json) => void; origin?: boolean } = {}): Promise<World> {
    const world = new World();
    world.config = testConfig(config);
    mkdirSync(world.root);
    world.git("init", "-q", "-b", "develop");
    world.git("config", "core.autocrlf", "false");
    await initTicketsWith({ root: world.root, prefix: "T" }, {}, world.seams());
    world.writeConfig();
    world.seed(seeds);
    world.commit("base");
    if (origin) {
      execFileSync("git", ["init", "-q", "--bare", "-b", "develop", join(world.base, "origin.git")], { env: world.env() });
      world.git("remote", "add", "origin", `file://${join(world.base, "origin.git")}`);
      world.git("push", "-q", "-u", "origin", "develop");
      world.git("remote", "set-head", "origin", "develop");
    }
    return world;
  }

  /** The same tickets in a plain directory, for tree mode. */
  static async createTree(seeds: Record<string, Seed> = {}, config?: (c: Json) => void): Promise<World> {
    const world = await World.create(seeds, { origin: false, ...(config ? { config } : {}) });
    rmSync(join(world.root, ".git"), { recursive: true });
    return world;
  }

  env(): NodeJS.ProcessEnv {
    return {
      ...process.env,
      PATH: this.searchPath,
      HOME: this.home,
      GIT_CONFIG_GLOBAL: join(this.home, ".gitconfig"),
      GIT_CONFIG_SYSTEM: "/dev/null",
      GIT_TERMINAL_PROMPT: "0",
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@example.com",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@example.com",
      ...this.extraEnv,
    };
  }

  seams(overrides: SeamOverrides = {}): FakeSeams {
    return fakeSeams({ env: () => this.env(), ...overrides });
  }

  open(options: Partial<OpenOptions> = {}, seams: FakeSeams = this.seams()): Promise<Tickets> {
    const mode = existsSync(join(this.root, ".git")) ? "git" : "tree";
    return openTicketsWith({ root: this.root, mode, identity: { login: "levente" } satisfies Identity, ...options }, {}, seams);
  }

  // ── files ──────────────────────────────────────────────────────────────────

  path(path: string): string {
    return join(this.root, path);
  }

  read(path: string): string {
    return readFileSync(this.path(path), "utf8");
  }

  exists(path: string): boolean {
    return existsSync(this.path(path));
  }

  write(path: string, content: string | Uint8Array): void {
    mkdirSync(dirname(this.path(path)), { recursive: true });
    writeFileSync(this.path(path), content);
  }

  replace(path: string, from: string | RegExp, to: string): void {
    const before = this.read(path);
    const after = before.replace(from, () => to);
    if (after === before) throw new Error(`${path} does not hold ${from}`);
    this.write(path, after);
  }

  editConfig(edit: (config: Json) => void): void {
    edit(this.config);
    this.writeConfig();
  }

  writeConfig(): void {
    this.write("tickets/config.yaml", stringify(this.config));
  }

  /** Change a repo schema, for example `ticket.json`. */
  editSchema(kind: string, edit: (schema: Json) => void): void {
    const schema = this.schemas[kind] ?? (getSchema(kind) as Json);
    edit(schema);
    this.schemas[kind] = schema;
    this.write(`tickets/.schema/${kind}.json`, `${JSON.stringify(schema, null, 2)}\n`);
  }

  seed(seeds: Record<string, Seed>): void {
    for (const [key, seed] of Object.entries(seeds)) {
      const { status: _s, resolution: _r, assignee: _a, links: _l, initial: _i, create: _c, events: _e, static: fields, ...spec } = seed;
      const files = folder(key, { ...spec, static: { type: "Task", reporter: "Levente Kiss", priority: "", ...fields }, events: seedEvents(seed) }, this.config, this.schemas);
      for (const [name, text] of Object.entries(files)) this.write(`tickets/${key}/${name}`, text);
      for (const [name, content] of Object.entries(spec.files ?? {})) this.write(`tickets/${key}/attachments/${name}`, content);
    }
  }

  events(key: string): Json[] {
    return this.lines(key).map((line) => JSON.parse(line));
  }

  lines(key: string): string[] {
    return this.read(`tickets/${key}/events.jsonl`).split("\n").filter(Boolean);
  }

  /** Parsed frontmatter of a file of a ticket. */
  front(key: string, name = "ticket.md"): Json {
    return parse(this.read(`tickets/${key}/${name}`).split("---\n")[1]);
  }

  // ── git ────────────────────────────────────────────────────────────────────

  git(...args: string[]): string {
    return execFileSync("git", args, { cwd: this.root, env: this.env(), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 }).trimEnd();
  }

  /** For a `git` that talks to a server in this process. */
  gitAsync(...args: string[]): Promise<void> {
    return new Promise((resolve, reject) => {
      execFile("git", args, { cwd: this.root, env: this.env() }, (error) => (error ? reject(error) : resolve()));
    });
  }

  tryGit(...args: string[]): { status: number | null; stderr: string } {
    const { status, stderr } = spawnSync("git", args, { cwd: this.root, env: this.env(), encoding: "utf8" });
    return { status, stderr };
  }

  commit(message = "c"): string {
    this.git("add", "-A");
    this.git("commit", "-q", "--allow-empty", "-m", message);
    return this.git("rev-parse", "HEAD");
  }

  /** Commit on the current branch and make it the remote's. */
  push(message = "c"): void {
    this.commit(message);
    this.git("push", "-q", "origin", "HEAD");
  }

  get sharedDirectory(): string {
    return join(this.root, ".git", "tix");
  }

  /** Lines of a registry file. */
  registry(name: "keys" | "claims"): Json[] {
    const path = join(this.sharedDirectory, name);
    return existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  }

  writeRegistry(name: "keys" | "claims", entries: object[]): void {
    mkdirSync(this.sharedDirectory, { recursive: true });
    writeFileSync(join(this.sharedDirectory, name), entries.map((e) => `${JSON.stringify(e)}\n`).join(""));
  }

  remove(): void {
    rmSync(this.base, { recursive: true, force: true, maxRetries: 3 });
  }

  /**
   * `S`: a hash of every file under `tickets/` and the shared directory. The search index is no ticket state, and lock
   * artefacts are listed only with `locks`.
   */
  snapshot({ locks = false }: { locks?: boolean } = {}): Record<string, string> {
    const all = { ...snapshot(this.path("tickets"), "tickets"), ...snapshot(this.sharedDirectory, ".git/tix") };
    const skipped = (path: string) => /search\.db/.test(path) || (!locks && /\/broken-|\/keys\.lock$|tickets\/\.lock$/.test(path));
    return Object.fromEntries(Object.entries(all).filter(([path]) => !skipped(path)));
  }
}

/** Path → content hash of every file below a directory. */
export function snapshot(directory: string, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  const visit = (path: string): void => {
    for (const name of readdirSync(path).sort()) {
      const child = join(path, name);
      const stat = lstatSync(child, { throwIfNoEntry: false });
      if (stat?.isDirectory()) visit(child);
      else if (stat?.isFile()) out[`${prefix}/${relative(directory, child)}`] = sha(readFileSync(child));
      else if (stat) out[`${prefix}/${relative(directory, child)}`] = "link";
    }
  };
  if (existsSync(directory)) visit(directory);
  return out;
}

/** Paths that differ between two snapshots. */
export const changedPaths = (a: Record<string, string>, b: Record<string, string>): string[] =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((path) => a[path] !== b[path]).sort();

/** The operation rejects with this code. Returns the error for further checks. */
export async function fails(promise: Promise<unknown>, code: TicketErrorCode): Promise<TicketError> {
  const error = await promise.then(
    (value) => new Error(`resolved with ${JSON.stringify(value)?.slice(0, 300)}`),
    (e: unknown) => e as Error,
  );
  if (!(error instanceof TicketError)) throw error;
  expect(`${error.code}: ${error.message}`).toMatch(new RegExp(`^${code}:`));
  return error;
}

/** `rule key-or-file` of diagnostics or conflicts, sorted. */
export const rulesOf = (error: TicketError): string[] => (error.details.diagnostics ?? []).filter((d) => d.severity === "error").map((d) => `${d.rule} ${d.file.replace(/^tickets\//, "")}`).sort();
export { sha };
