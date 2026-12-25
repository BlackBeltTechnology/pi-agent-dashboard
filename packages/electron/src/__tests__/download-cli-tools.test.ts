/**
 * Pinned download of the bundled agent CLI tools, against a loopback server and
 * small fake archives. No network, no compiler.
 *
 * See change: bundle-agent-cli-tools (test-plan E1-E5, X1-X5).
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo, Socket } from "node:net";
import os from "node:os";
import path from "node:path";
import { crc32, gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error — plain .mjs module, no type declarations by design.
import { main } from "../../scripts/download-cli-tools.mjs";
// @ts-expect-error — plain .mjs module, no type declarations by design.
import { readPins } from "../../scripts/lib/cli-tools.mjs";

const TARGETS = ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64", "win32-arm64", "win32-x64"];
const sha = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

// ── tiny archive writers (they can write entries real tools refuse to) ──────

interface Entry {
  name: string;
  data?: string;
  /** Symbolic link target. */
  link?: string;
}

function tarGz(entries: Entry[]): Buffer {
  const blocks: Buffer[] = [];
  for (const { name, data = "", link } of entries) {
    const body = Buffer.from(link ? "" : data);
    const head = Buffer.alloc(512);
    head.write(name, 0);
    head.write("0000755\0", 100);
    head.write("0000000\0", 108);
    head.write("0000000\0", 116);
    head.write(`${body.length.toString(8).padStart(11, "0")}\0`, 124);
    head.write("00000000000\0", 136);
    head.write("        ", 148);
    head.write(link ? "2" : "0", 156);
    if (link) head.write(link, 157);
    head.write("ustar\x0000", 257);
    const sum = head.reduce((a, b) => a + b, 0);
    head.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
    blocks.push(head, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

function zip(entries: Entry[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const { name, data = "", link } of entries) {
    const body = Buffer.from(link ?? data);
    const file = Buffer.from(name);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt32LE(crc32(body), 10);
    common.writeUInt32LE(body.length, 14);
    common.writeUInt32LE(body.length, 18);
    common.writeUInt16LE(file.length, 22);
    const local = Buffer.concat([Buffer.from("PK\x03\x04"), common, file, body]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(((link ? 0o120777 : 0o100755) << 16) >>> 0, 6);
    tail.writeUInt32LE(offset, 10);
    centrals.push(Buffer.concat([Buffer.from("PK\x01\x02"), Buffer.from([20, 3]), common, tail, file]));
    locals.push(local);
    offset += local.length;
  }
  const central = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06");
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, central, end]);
}

// ── loopback release server + pin file ──────────────────────────────────────

let root: string;
let outDir: string;
let pinsFile: string;
let base: string;
let server: http.Server;
let assets: Record<string, Buffer | ((res: http.ServerResponse) => void)>;
let requests: string[];
let errors: string;
let sockets: Set<Socket>;

type Pins = Record<string, { version: string; targets: Record<string, { asset: string; sha256?: string; source?: boolean }> }>;
let pins: Pins;

const LICENSE = "licence text\n";

function pinTool(id: string, version: string, executables: string[], asset: string, body: Buffer, targets = ["linux-x64"]) {
  assets[asset] = body;
  assets[`${id}-LICENSE`] = Buffer.from(LICENSE);
  pins[id] = {
    name: id,
    version,
    repository: `https://example.test/${id}`,
    releaseUrl: base,
    license: "MIT",
    executables,
    licenses: [{ file: "LICENSE", url: `${base}/${id}-LICENSE`, sha256: sha(LICENSE) }],
    targets: Object.fromEntries(targets.map((t) => [t, { asset, sha256: sha(body) }])),
  } as Pins[string];
}

async function run(target = "linux-x64", overrides: Record<string, unknown> = {}): Promise<number> {
  fs.writeFileSync(pinsFile, JSON.stringify({ tools: pins }));
  const [platform, arch] = target.split("-");
  requests = [];
  errors = "";
  return main(["--platform", platform, "--arch", arch], { outDir, pinsFile, ...overrides });
}

const tool = (name: string) => path.join(outDir, "bin", name);
const manifest = () => JSON.parse(fs.readFileSync(path.join(outDir, "manifest.json"), "utf8"));
/** Nothing but the listed names is left beside the tools folder. */
const leftovers = () => fs.readdirSync(path.dirname(outDir));

beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation((m) => {
    errors += `${m}\n`;
  });
  root = fs.mkdtempSync(path.join(os.tmpdir(), "cli-tools-"));
  outDir = path.join(root, "resources", "tools");
  pinsFile = path.join(root, "pins.json");
  assets = {};
  pins = {};
  requests = [];
  sockets = new Set();
  server = http.createServer((req, res) => {
    const name = (req.url ?? "").slice(1);
    requests.push(name);
    const asset = assets[name];
    if (typeof asset === "function") asset(res);
    else if (asset) res.end(asset);
    else res.writeHead(404).end();
  });
  server.on("connection", (s) => {
    sockets.add(s);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  pinTool("rg", "1.0.0", ["rg"], "rg.tar.gz", tarGz([{ name: "rg-1.0.0/rg", data: "rg one" }, { name: "rg-1.0.0/README.md", data: "x" }]));
  pinTool("jq", "3.0.0", ["jq"], "jq-linux-amd64", Buffer.from("jq three"));
  pinTool("uv", "2.0.0", ["uv", "uvx"], "uv.zip", zip([{ name: "uv", data: "uv two" }, { name: "uvx", data: "uvx two" }, { name: "uvw", data: "no" }]));
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const s of sockets) s.destroy();
  await new Promise((r) => server.close(r));
  fs.rmSync(root, { recursive: true, force: true });
});

describe("pin file (E1)", () => {
  const real = readPins() as Pins;

  it("pins every tool for every target", () => {
    expect(Object.keys(real).sort()).toEqual(["fd", "jq", "rg", "uv"]);
    const entries = Object.values(real).flatMap((t) => Object.entries(t.targets));
    expect(entries).toHaveLength(24);
    for (const t of Object.values(real)) expect(Object.keys(t.targets).sort()).toEqual(TARGETS);
    for (const [, pin] of entries) expect(pin.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("builds jq from source on macOS only", () => {
    const fromSource = Object.entries(real).flatMap(([id, t]) =>
      Object.entries(t.targets).filter(([, p]) => p.source).map(([target, p]) => [id, target, p.asset]),
    );
    expect(fromSource).toEqual([
      ["jq", "darwin-arm64", "jq-1.8.2.tar.gz"],
      ["jq", "darwin-x64", "jq-1.8.2.tar.gz"],
    ]);
  });
});

describe("download", () => {
  it("unpacks exactly the named executables and records their hashes (E2)", async () => {
    expect(await run(), errors).toBe(0);
    expect(fs.readdirSync(path.join(outDir, "bin")).sort()).toEqual(["jq", "rg", "uv", "uvx"]);
    expect(fs.readFileSync(tool("rg"), "utf8")).toBe("rg one");
    expect(fs.readFileSync(tool("jq"), "utf8")).toBe("jq three");
    expect(fs.readFileSync(tool("uvx"), "utf8")).toBe("uvx two");
    if (process.platform !== "win32") {
      for (const f of ["jq", "rg", "uv", "uvx"]) expect(fs.statSync(tool(f)).mode & 0o777).toBe(0o755);
    }
    const { files, tools } = manifest();
    expect(files["bin/rg"]).toBe(sha("rg one"));
    expect(files["bin/jq"]).toBe(sha("jq three"));
    expect(files["bin/uv"]).toBe(sha("uv two"));
    expect(files["bin/uvx"]).toBe(sha("uvx two"));
    expect(files["licenses/rg/LICENSE"]).toBe(sha(LICENSE));
    expect(tools.rg).toMatchObject({ version: "1.0.0", repository: "https://example.test/rg" });
    expect(leftovers()).toEqual(["tools"]);
  });

  it("does nothing when pins and files are unchanged (E3)", async () => {
    await run();
    const before = fs.statSync(tool("rg")).mtimeMs;
    expect(await run()).toBe(0);
    expect(requests).toEqual([]);
    expect(fs.statSync(tool("rg")).mtimeMs).toBe(before);
  });

  it("replaces the tools when a pin changes (E4)", async () => {
    await run();
    pinTool("rg", "1.1.0", ["rg"], "rg.tar.gz", tarGz([{ name: "rg-1.1.0/rg", data: "rg newer" }]));
    expect(await run()).toBe(0);
    expect(fs.readFileSync(tool("rg"), "utf8")).toBe("rg newer");
    expect(manifest().tools.rg.version).toBe("1.1.0");
    expect(leftovers()).toEqual(["tools"]);
  });

  it.each([
    ["a changed executable", () => fs.writeFileSync(tool("rg"), "rg onE"), "bin/rg"],
    ["a deleted licence", () => fs.rmSync(path.join(outDir, "licenses", "rg", "LICENSE")), "licenses/rg/LICENSE"],
  ])("restores %s (E5)", async (_name, damage, file) => {
    await run();
    damage();
    expect(await run()).toBe(0);
    expect(sha(fs.readFileSync(path.join(outDir, file)))).toBe(manifest().files[file]);
  });

  it("refuses a file that does not match its hash and keeps the earlier folder (X1)", async () => {
    await run();
    const expected = "0".repeat(64);
    pins.rg.targets["linux-x64"].sha256 = expected;
    expect(await run()).not.toBe(0);
    expect(errors).toContain("rg");
    expect(errors).toContain(expected);
    expect(errors).toContain(sha(assets["rg.tar.gz"] as Buffer));
    expect(fs.readFileSync(tool("rg"), "utf8")).toBe("rg one");
    expect(leftovers()).toEqual(["tools"]);
  });

  it("fails on a missing hash before any request (X2)", async () => {
    pinTool("fd", "1.0.0", ["fd"], "fd.tar.gz", tarGz([{ name: "fd", data: "fd" }]));
    for (const id of ["rg", "jq", "uv"]) pins[id].targets["linux-arm64"] = pins[id].targets["linux-x64"];
    pins.fd.targets["linux-arm64"] = { asset: "fd.tar.gz" };
    expect(await run("linux-arm64")).not.toBe(0);
    expect(errors).toMatch(/fd.*linux-arm64/);
    expect(requests).toEqual([]);
  });

  describe("unsafe archives (X3)", () => {
    const pack = { "tar.gz": tarGz, zip };
    const cases = (Object.keys(pack) as (keyof typeof pack)[]).flatMap((kind) => [
      { kind, what: "entry ../evil", bad: { name: "../evil", data: "evil" }, ok: false },
      { kind, what: "link to /etc/passwd", bad: { name: "rg-1/passwd", link: "/etc/passwd" }, ok: false },
      { kind, what: "link that climbs out", bad: { name: "rg-1/up", link: "../../evil" }, ok: false },
      { kind, what: "link that stays inside", bad: { name: "rg-1/doc", link: "../rg-1/rg" }, ok: true },
    ]);
    it.each(cases)("$kind with $what → ok=$ok", async ({ kind, bad, ok }) => {
      pinTool("rg", "1.0.0", ["rg"], `rg.${kind}`, pack[kind]([{ name: "rg-1/rg", data: "rg one" }, bad]));
      expect((await run()) === 0, errors).toBe(ok);
      if (!ok) expect(errors).toMatch(/evil|passwd/);
      expect(leftovers()).toEqual(ok ? ["tools"] : []);
      expect(fs.readdirSync(root).sort()).toEqual(["pins.json", "resources"]);
    });
  });

  it.each([
    ["sends no data", (_res: http.ServerResponse) => {}],
    [
      "closes half-way",
      (res: http.ServerResponse) => {
        res.writeHead(200, { "content-length": "1000" });
        res.write("half", () => res.destroy());
      },
    ],
  ])("fails when the server %s (X4)", async (_name, reply) => {
    assets["rg.tar.gz"] = reply;
    expect(await run("linux-x64", { idleMs: 200 })).not.toBe(0);
    expect(errors).toContain(`${base}/rg.tar.gz`);
    expect(leftovers()).toEqual([]);
  });

  it("names the Xcode command line tools when no C compiler is present (X5)", async () => {
    pins.jq.targets["darwin-arm64"] = { ...pins.jq.targets["linux-x64"], source: true };
    for (const id of ["rg", "uv"]) pins[id].targets["darwin-arm64"] = pins[id].targets["linux-x64"];
    const empty = path.join(root, "empty");
    fs.mkdirSync(empty);
    expect(await run("darwin-arm64", { env: { PATH: empty } })).not.toBe(0);
    expect(errors).toContain("Xcode command line tools");
    expect(requests).toEqual([]);
  });
});

it("the tools folder is ignored by git and by the Docker build", () => {
  const repo = path.resolve(import.meta.dirname, "../../../..");
  const folder = "packages/electron/resources/tools";
  expect(fs.readFileSync(path.join(repo, ".dockerignore"), "utf8").split("\n")).toContain(folder);
  expect(execFileSync("git", ["check-ignore", `${folder}/manifest.json`], { cwd: repo, encoding: "utf8" })).toContain(folder);
});
