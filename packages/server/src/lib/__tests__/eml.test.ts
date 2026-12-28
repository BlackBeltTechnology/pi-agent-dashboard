/**
 * `.eml` preview against the real `mailparser` (no mock).
 *
 * #X1: a hostile address header must not hang the parser (GHSA-v53p-9fqp-m79j,
 * quadratic address parsing). The parser is synchronous, so only a killed child
 * process can observe the hang. #X2: a normal multipart message keeps its shape.
 *
 * See change: bump-runtime-security-advisories (test-plan #X1, #X2).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveNativeTsLoader } from "@blackbelt-technology/pi-dashboard-shared/platform/ts-loader-select.mjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearEmlCache, loadParsedEml, toParseResult } from "../eml.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const child = path.join(here, "fixtures", "eml-parse-child.ts");

/** The child is killed after this; the fixed parser needs well under a second. */
const KILL_AFTER_MS = 30_000;

const MULTIPART = [
  "From: Ann Sender <ann@example.com>",
  "To: Bob Reader <bob@example.com>",
  "Subject: =?utf-8?Q?Quarterly_r=C3=A9sum=C3=A9?=",
  "Date: Mon, 05 Jan 2026 10:00:00 +0000",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="mix"',
  "",
  "--mix",
  'Content-Type: multipart/alternative; boundary="alt"',
  "",
  "--alt",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "Plain hello",
  "--alt",
  "Content-Type: text/html; charset=utf-8",
  "",
  '<p onclick="steal()">Rich <b>hello</b></p><script>steal()</script>',
  "--alt--",
  "--mix",
  'Content-Type: text/csv; name="data.csv"',
  'Content-Disposition: attachment; filename="data.csv"',
  "Content-Transfer-Encoding: base64",
  "",
  Buffer.from("a,b\n1,2\n").toString("base64"),
  "--mix--",
  "",
].join("\r\n");

describe(".eml preview with the real mailparser", () => {
  let tmp: string;

  beforeEach(async () => {
    clearEmlCache();
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), "eml-real-"));
  });
  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it("#X1 parses a hostile To: header without hanging", async () => {
    const file = path.join(tmp, "hostile.eml");
    await fs.writeFile(file, `From: a@example.com\r\nTo: ${"[x]".repeat(200_000)}\r\nSubject: survived\r\n\r\nbody\r\n`);
    const res = spawnSync(
      process.execPath,
      ["--no-warnings", "--import", resolveNativeTsLoader(), child, file],
      { encoding: "utf8", timeout: KILL_AFTER_MS, killSignal: "SIGKILL" },
    );
    expect({ signal: res.signal, status: res.status, stdout: res.stdout }, res.stderr).toEqual({
      signal: null,
      status: 0,
      stdout: "survived",
    });
  }, KILL_AFTER_MS + 15_000);

  it("#X2 keeps headers, bodies and attachment metadata of a multipart message", async () => {
    const file = path.join(tmp, "multipart.eml");
    await fs.writeFile(file, MULTIPART);
    const parsed = await loadParsedEml(file, await fs.stat(file));
    const result = await toParseResult(parsed, { allowRemote: false });

    expect(result.headers).toMatchObject({
      from: '"Ann Sender" <ann@example.com>',
      to: '"Bob Reader" <bob@example.com>',
      subject: "Quarterly résumé",
    });
    expect(result.text.trim()).toBe("Plain hello");
    expect(result.html.trim()).toBe("<p>Rich <b>hello</b></p>");
    expect(result.hasRemote).toBe(false);
    expect(result.attachments).toEqual([
      { index: 0, filename: "data.csv", mimeType: "text/csv", size: 8, contentId: null, isInline: false },
    ]);
  });
});
