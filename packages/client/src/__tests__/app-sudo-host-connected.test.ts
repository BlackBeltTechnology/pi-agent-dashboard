/**
 * Static scan: every `SudoCredentialHost` mount in App.tsx gets the socket-open flag.
 * See change: add-sudo-credential-prompt.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import * as url from "node:url";
import { describe, expect, it } from "vitest";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.resolve(__dirname, "../App.tsx"), "utf8");

/**
 * @structural-pin the flag is passed inline in App; rendering App needs the full WS + router stack
 */
describe("App passes the connection state to the sudo prompt", () => {
  it("passes the socket-open flag to every SudoCredentialHost mount", () => {
    const mounts = src.match(/<SudoCredentialHost [^>]*>/g) ?? [];
    expect(mounts.length).toBeGreaterThanOrEqual(2);
    for (const m of mounts) expect(m).toContain('connected={status === "connected"}');
  });
});
