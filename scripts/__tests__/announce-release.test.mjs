// scripts/announce-release.mjs — manual Discord re-announce of a published
// release (change: release-pipeline-followups-0-12, D4; test-plan E7, X11–X16).
// `gh` is a stub executable on PATH that logs its argv; the webhook is a local
// HTTP stub that counts requests. The script runs as a child process with an
// async spawn, so the in-process HTTP stub can answer.
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", "announce-release.mjs");

let root;
let bin;
let server;
let port;
let requests;
let reply;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "announce-release-"));
  bin = join(root, "bin");
  mkdirSync(bin);
  // gh: logs argv; STUB_GH_FAIL=1 → "release not found" exit 1; else prints STUB_GH_JSON.
  writeFileSync(
    join(bin, "gh"),
    `#!/bin/sh
echo "gh $*" >> "$STUB_LOG"
if [ -n "$STUB_GH_FAIL" ]; then echo "release not found" >&2; exit 1; fi
printf '%s' "$STUB_GH_JSON"
`,
  );
  chmodSync(join(bin, "gh"), 0o755);
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      requests.push({ url: req.url, body });
      res.writeHead(reply.status, { "Content-Type": "text/plain" });
      res.end(reply.body);
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  port = server.address().port;
});
afterAll(async () => {
  await new Promise((r) => server.close(r));
  rmSync(root, { recursive: true, force: true });
});
beforeEach(() => {
  requests = [];
  reply = { status: 204, body: "" };
});

let n = 0;
function run({ tag, gh = {}, webhook } = {}) {
  const log = join(root, `log-${n++}`);
  writeFileSync(log, "");
  const env = { PATH: `${bin}:${process.env.PATH}`, STUB_LOG: log, HOME: root };
  if (tag !== undefined) env.TAG = tag;
  if (gh.fail) env.STUB_GH_FAIL = "1";
  env.STUB_GH_JSON = JSON.stringify(gh.json ?? {});
  if (webhook !== undefined) env.DISCORD_WEBHOOK_URL = webhook;
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (status) =>
      resolve({ status, out, ghLog: existsSync(log) ? readFileSync(log, "utf8") : "" }),
    );
  });
}

const published = { name: "v0.12.0", url: "https://example.test/releases/v0.12.0", body: "## Fixed\n- a thing\n", isDraft: false, isPrerelease: false };
const hook = (p = "/api/webhooks/1/tok") => `http://127.0.0.1:${port}${p}`;

describe("E7: the tag is validated before any gh call", () => {
  for (const tag of ["v0.12.0", "v10.0.1", "v0.12.1-rc.1"]) {
    it(`accepts ${JSON.stringify(tag)}`, async () => {
      const r = await run({ tag, gh: { json: published } });
      expect(r.ghLog).toContain(`gh release view ${tag}`);
    });
  }
  for (const tag of ["", "0.12.0", "v0.12", "v0.12.0;id", "v0.12.0 ", "v0.12.0\n"]) {
    it(`rejects ${JSON.stringify(tag)}`, async () => {
      const r = await run({ tag, gh: { json: published }, webhook: hook() });
      expect(r.status).toBe(1);
      expect(r.ghLog).toBe("");
      expect(requests).toHaveLength(0);
    });
  }
  it("rejects an unset TAG", async () => {
    const r = await run({ gh: { json: published } });
    expect(r.status).toBe(1);
    expect(r.ghLog).toBe("");
  });
});

describe("release state is checked before posting", () => {
  it("X11: gh release view failing → not found or still a draft, no post", async () => {
    const r = await run({ tag: "v0.12.0", gh: { fail: true }, webhook: hook() });
    expect(r.status).toBe(1);
    expect(r.out).toContain("not found or still a draft");
    expect(requests).toHaveLength(0);
  });

  it("X12: a prerelease is refused even with the secret unset", async () => {
    const r = await run({ tag: "v0.12.0", gh: { json: { ...published, isPrerelease: true } } });
    expect(r.status).toBe(1);
    expect(r.out).toContain("prerelease");
    expect(requests).toHaveLength(0);
  });

  it("X13: a draft is refused", async () => {
    const r = await run({ tag: "v0.12.0", gh: { json: { ...published, isDraft: true } }, webhook: hook() });
    expect(r.status).toBe(1);
    expect(r.out).toContain("draft");
    expect(requests).toHaveLength(0);
  });

  it("X14: a published release with the secret unset skips cleanly", async () => {
    const r = await run({ tag: "v0.12.0", gh: { json: published } });
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/skip/i);
    expect(requests).toHaveLength(0);
  });
});

describe("posting", () => {
  it("X15: one POST with the release title and no mentions; webhook never on gh argv", async () => {
    const url = hook("/api/webhooks/1/tok");
    const r = await run({ tag: "v0.12.0", gh: { json: published }, webhook: url });
    expect(r.status, r.out).toBe(0);
    expect(requests).toHaveLength(1);
    const payload = JSON.parse(requests[0].body);
    expect(payload.embeds[0].title).toBe("Released v0.12.0");
    expect(payload.allowed_mentions).toEqual({ parse: [] });
    expect(r.ghLog).not.toContain(url);
    expect(r.ghLog).not.toContain("tok");
  });

  it("X16: a Discord 500 turns the run red without leaking the webhook", async () => {
    reply = { status: 500, body: "boom" };
    const r = await run({ tag: "v0.12.0", gh: { json: published }, webhook: hook("/api/webhooks/1/SECRETTOKEN") });
    expect(r.status).not.toBe(0);
    expect(r.out).toContain("500");
    expect(r.out).toContain("boom");
    expect(r.out).not.toContain("SECRETTOKEN");
  });
});
