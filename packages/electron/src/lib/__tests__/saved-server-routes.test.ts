/** Saved server list → pinned refs (config.json is user-editable: malformed parts are dropped). */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readSavedServers } from "../saved-server-routes.js";

const F = `sha256:${"A".repeat(43)}`;
let dir: string;
let file: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "saved-"));
  file = path.join(dir, "config.json");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const write = (knownServers: unknown) => fs.writeFileSync(file, JSON.stringify({ knownServers }));

describe("readSavedServers", () => {
  it("reads every route of a pinned entry", () => {
    write([
      {
        host: "192.168.16.203",
        port: 8000,
        fingerprint: F,
        routes: [
          { host: "box.share.zrok.io", port: 443, scheme: "https" },
          { host: "192.168.16.208", port: 8000, scheme: "http" },
        ],
      },
    ]);
    expect(readSavedServers(file)).toEqual([
      {
        fingerprint: F,
        refs: [
          { scheme: "https", host: "box.share.zrok.io", port: 443 },
          { scheme: "http", host: "192.168.16.208", port: 8000 },
        ],
      },
    ]);
  });

  it("reads an entry without routes as its host and port", () => {
    write([{ host: "192.168.16.208", port: 8000, fingerprint: F }]);
    expect(readSavedServers(file)).toEqual([{ fingerprint: F, refs: [{ scheme: "http", host: "192.168.16.208", port: 8000 }] }]);
  });

  it("skips entries without a fingerprint and malformed routes", () => {
    write([
      null,
      { host: "10.0.0.1", port: 8000 },
      {
        fingerprint: F,
        routes: [null, { host: "evil/#", port: 8000, scheme: "http" }, { host: "10.0.0.2", port: 0, scheme: "http" }, { host: "10.0.0.3", port: 8000, scheme: "ftp" }],
      },
    ]);
    expect(readSavedServers(file)).toEqual([]);
  });

  it("a missing or unparseable file yields nothing", () => {
    expect(readSavedServers(file)).toEqual([]);
    fs.writeFileSync(file, "{");
    expect(readSavedServers(file)).toEqual([]);
  });
});
