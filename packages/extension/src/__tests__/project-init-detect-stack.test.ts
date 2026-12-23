/**
 * Stack detection: marker files → best-guess stack; bare dir → null.
 * See change: project-init-skill-and-profiles.
 */

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { detectStack, STACKS, stackSubstitutions } from "../project-init/detect-stack.js";

describe("project-init detect-stack", () => {
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-stack-")); });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const touch = (name: string, body = "") => fs.writeFileSync(path.join(dir, name), body);

  it("returns null for a bare directory", () => {
    expect(detectStack(dir)).toBeNull();
  });

  it.each([
    ["pnpm-lock.yaml", "pnpm"],
    ["yarn.lock", "yarn"],
    ["bun.lockb", "bun"],
    ["package-lock.json", "npm"],
    ["Cargo.toml", "cargo"],
    ["go.mod", "go"],
    ["poetry.lock", "poetry"],
    ["requirements.txt", "pip"],
    ["pom.xml", "maven"],
    ["build.gradle", "gradle"],
  ])("detects %s → %s", (marker, id) => {
    touch(marker);
    expect(detectStack(dir)?.id).toBe(id);
  });

  it("prefers a JS lockfile over a plain package.json", () => {
    touch("package.json", "{}");
    touch("pnpm-lock.yaml");
    expect(detectStack(dir)?.id).toBe("pnpm");
  });

  it("prefers the Maven wrapper when mvnw sits next to pom.xml", () => {
    touch("pom.xml");
    touch("mvnw");
    const stack = detectStack(dir);
    expect(stack?.id).toBe("mavenw");
    expect(stack?.initCommand.startsWith("./mvnw ")).toBe(true);
  });

  it("never uses dependency:go-offline as the Maven init command", () => {
    for (const id of ["maven", "mavenw"]) {
      expect(STACKS[id]!.initCommand).not.toContain("go-offline");
      expect(STACKS[id]!.install).not.toContain("go-offline");
      // Aggregator poms never create the root target/ the gate tests for.
      expect(STACKS[id]!.initCommand.endsWith("&& mkdir -p target")).toBe(true);
    }
  });

  it("classifies pyproject.toml with [tool.poetry] as poetry, else pip", () => {
    touch("pyproject.toml", "[tool.poetry]\nname='x'\n");
    expect(detectStack(dir)?.id).toBe("poetry");
    fs.rmSync(path.join(dir, "pyproject.toml"));
    touch("pyproject.toml", "[build-system]\n");
    expect(detectStack(dir)?.id).toBe("pip");
  });

  // `go.sum` proves nothing: absent for a module without dependencies, committed
  // before anything is downloaded. The gate asks Go, offline, instead.
  // See change: fix-worktree-init-hooks (#1366).
  describe.skipIf(process.platform === "win32")("go init gate", () => {
    // Stub `go`: logs its proxy env + args, writes the modfile's `go.sum` as real Go
    // may, exits with GO_STUB_EXIT.
    const runGate = (goExit: number) => {
      const bin = path.join(dir, "bin");
      fs.mkdirSync(bin);
      fs.writeFileSync(
        path.join(bin, "go"),
        '#!/bin/sh\necho "$GOWORK $GOPROXY $GONOPROXY $1 $2" > "$GO_STUB_LOG"\nmod=go.mod\nfor a in "$@"; do case "$a" in -modfile=*) mod="${a#-modfile=}";; esac; done\necho sum > "${mod%.mod}.sum"\nexit "$GO_STUB_EXIT"\n',
        { mode: 0o755 },
      );
      const log = path.join(dir, "go.log");
      const res = spawnSync("bash", ["-c", STACKS.go!.initGate], {
        cwd: dir,
        env: { PATH: `${bin}:/usr/bin:/bin`, GO_STUB_EXIT: String(goExit), GO_STUB_LOG: log },
      });
      return { needsInit: res.status === 0, call: fs.readFileSync(log, "utf-8").trim() };
    };

    it("is clear without a go.sum when every module resolves offline", () => {
      touch("go.mod", "module example\n\ngo 1.25\n");
      expect(runGate(0)).toEqual({ needsInit: false, call: "off off none mod download" });
    });

    it("never writes to the project", () => {
      touch("go.mod", "module example\n");
      runGate(0);
      expect(fs.readdirSync(dir).filter((f) => f.startsWith("go.")).sort()).toEqual(["go.log", "go.mod"]);
    });

    it("needs init with a committed go.sum when modules are not downloaded", () => {
      touch("go.mod", "module example\n");
      touch("go.sum", "");
      expect(runGate(1).needsInit).toBe(true);
    });
  });

  it("every stack fills all template substitution keys", () => {
    for (const stack of Object.values(STACKS)) {
      const subs = stackSubstitutions(stack);
      expect(Object.keys(subs).sort()).toEqual(
        ["BUILD_CMD", "INIT_COMMAND", "INIT_GATE", "INSTALL_CMD", "TEST_CMD"].sort(),
      );
      expect(Object.values(subs).every((v) => v.length > 0)).toBe(true);
    }
  });
});
