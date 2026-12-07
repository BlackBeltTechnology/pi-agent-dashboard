// Git-scope rig of the tool suites (9.9, 9.9e, 9.9f): `<root>` of the lessons rig becomes a git repo with a
// GitHub-style remote, one commit, a docs file and kb config; the forge is a fake adapter with PR fixtures;
// kernel + the real kb-extension (its git scope wired to the fake forge) boot on it.
// See change: context-manager-kernel (tasks 9.9, 9.9e, 9.9f).
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ForgeAdapter, ForgeItem } from "@blackbelt-technology/pi-dashboard-kb";
import { kernelExtension } from "./chassis-fixtures.js";
import { createFakePi, type FakePi } from "./fake-pi.js";
import { kbFake } from "./kb-rig.js";
import type { LessonsRig } from "./lessons-rig.js";
import { writeDoc, writeKbConfig } from "./tool-rig.js";

const GIT_ENV = { GIT_AUTHOR_NAME: "Test Author", GIT_AUTHOR_EMAIL: "author@example.test", GIT_COMMITTER_NAME: "Test Author", GIT_COMMITTER_EMAIL: "author@example.test", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
const git = (cwd: string, ...args: string[]): string => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, ...GIT_ENV } });

export const pr = (n: number, title: string): ForgeItem => ({
  kind: "pr",
  number: n,
  title,
  body: "",
  state: "open",
  author: "alice",
  labels: [],
  createdAt: "2026-09-01T00:00:00Z",
  updatedAt: `2026-09-01T00:${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}Z`,
});

/** A fake forge adapter serving `items`; `delayMs` holds each listing (abortable). */
export function fakeForge(items: ForgeItem[]): ForgeAdapter {
  return {
    id: "github",
    endpoints: ["issues"],
    sharedNumberSpace: true,
    async list(_ep, a) {
      const rows = items.filter((i) => Date.parse(i.updatedAt) >= Date.parse(a.since)).slice(0, 100);
      return { status: "ok", items: rows, full: rows.length >= 100, etag: null, rate: null };
    },
    async comments() {
      return { status: "ok", comments: [], etag: null, rate: null };
    },
  };
}

/** `<root>`: a GitHub-remote repo with a docs file (`token`) and a commit whose subject contains `token`. */
export function gitProject(rig: LessonsRig): void {
  git(rig.root, "remote", "add", "origin", "https://github.com/a/r.git");
  writeKbConfig(rig.root, ["docs"]);
  writeDoc(rig.root, "docs/alpha.md", "Alpha Guide", { "Token Rotation": "the token rotation keeps the refresh token fresh" });
  writeFileSync(join(rig.root, "token.txt"), "token\n");
  git(rig.root, "add", "-A");
  git(rig.root, "commit", "-q", "-m", "fix token handling");
}

/** Kernel + real kb-extension on the git project, its forge fixed to `items`. */
export async function bootGit(rig: LessonsRig, items: ForgeItem[] = [pr(12, "token handling pr"), pr(13, "token docs pr")]): Promise<FakePi> {
  const forge = fakeForge(items);
  const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir), kbFake({ gitScope: { log: () => {}, adapterFor: () => forge } })] });
  await fake.start();
  return fake;
}
