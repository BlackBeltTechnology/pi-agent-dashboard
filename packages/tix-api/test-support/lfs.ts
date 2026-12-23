/** Git LFS for tests: the gate, a loopback server, and repositories set up to use it. */
import { spawnSync } from "node:child_process"; // ban:child_process-ok (test fixture: looks for git-lfs)
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { delimiter, join } from "node:path";
import { existsSync, mkdirSync, symlinkSync } from "node:fs";
import type { World } from "./world.js";

/**
 * Whether cases that need git-lfs can run. Without it they are skipped with a reason, but fail in CI, where a skip
 * would hide them for good.
 */
export function requireGitLfs(env: Readonly<Record<string, string | undefined>> = process.env): { run: true } | { run: false; reason: string } {
  const { status } = spawnSync("git", ["lfs", "version"], { env: env as NodeJS.ProcessEnv, stdio: "ignore" });
  if (status === 0) return { run: true };
  const reason = "git-lfs is not installed";
  if (env.CI) throw new Error(`${reason}, and CI is set: these tests must run in CI`);
  return { run: false, reason };
}

/** A `PATH` that has `git` and no `git-lfs`. */
export function pathWithoutLfs(world: World): string {
  const directory = join(world.base, "bin-without-lfs");
  if (!existsSync(directory)) {
    mkdirSync(directory);
    for (const name of ["git", "sh"]) {
      const found = (process.env.PATH ?? "").split(delimiter).map((d) => join(d, name)).find(existsSync);
      if (found) symlinkSync(found, join(directory, name));
    }
  }
  // `git lfs` is also looked up in git's own directory.
  const own = spawnSync("git", ["--exec-path"], { encoding: "utf8" }).stdout.trim();
  if (existsSync(join(own, "git-lfs"))) throw new Error(`git-lfs is installed in ${own}, so it cannot be hidden`);
  return directory;
}

/** Turn the LFS filters on in the repository, without its hooks. */
export function enableLfs(world: World): void {
  world.git("lfs", "install", "--local");
}

/** The batch API of Git LFS with basic transfers, objects in memory. */
export class LfsServer {
  readonly objects = new Map<string, Buffer>();
  /** Object ids handed out. */
  readonly downloads: string[] = [];
  private server!: Server;
  private readonly status: number;

  private constructor(status: number) {
    this.status = status;
  }

  /** With a `status` other than 200 every request is refused with it. */
  static async start(status = 200): Promise<LfsServer> {
    const lfs = new LfsServer(status);
    lfs.server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (c) => chunks.push(c));
      request.on("end", () => {
        const body = Buffer.concat(chunks);
        const json = (value: unknown, code = 200) => {
          response.writeHead(code, { "content-type": "application/vnd.git-lfs+json" });
          response.end(JSON.stringify(value));
        };
        const url = request.url ?? "";
        if (lfs.status !== 200) return json({ message: "refused" }, lfs.status);
        if (url.endsWith("/objects/batch")) {
          const { operation, objects } = JSON.parse(body.toString()) as { operation: string; objects: { oid: string; size: number }[] };
          return json({
            transfer: "basic",
            objects: objects.map(({ oid, size }) => {
              const known = lfs.objects.has(oid);
              if (operation === "download" && !known) return { oid, size, error: { code: 404, message: "missing" } };
              return { oid, size, ...(operation === "upload" && known ? {} : { actions: { [operation]: { href: `${lfs.origin}/object/${oid}` } } }) };
            }),
          });
        }
        const oid = url.split("/").at(-1) ?? "";
        if (request.method === "PUT") {
          lfs.objects.set(createHash("sha256").update(body).digest("hex"), body);
          return json({});
        }
        const content = lfs.objects.get(oid);
        if (!content) return json({ message: "missing" }, 404);
        lfs.downloads.push(oid);
        response.writeHead(200, { "content-type": "application/octet-stream" });
        response.end(content);
      });
    });
    await new Promise<void>((resolve) => lfs.server.listen(0, "127.0.0.1", resolve));
    return lfs;
  }

  get origin(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  /** What `lfs.url` names. */
  get url(): string {
    return `${this.origin}/r.git/info/lfs`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }
}
