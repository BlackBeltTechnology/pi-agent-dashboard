/** Only the configured folder automation may file newsletters without a prompt; everything else → false. */
import { mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { mayFileNewsletters } from "../unattended.js";

const cwd = mkdtempSync(join(tmpdir(), "gmail-unattended-"));
const other = mkdtempSync(join(tmpdir(), "gmail-unattended-"));
const config = { newsletterFiling: { cwd, automation: "news" } };
const session = (over: Record<string, unknown> = {}) => ({ cwd, automationRun: { name: "news", scope: "folder" }, ...over });

describe("mayFileNewsletters", () => {
  it("allows the configured automation, also through a symlinked folder", async () => {
    expect(await mayFileNewsletters(config, session())).toBe(true);
    const link = join(other, "link");
    symlinkSync(cwd, link);
    expect(await mayFileNewsletters(config, session({ cwd: link }))).toBe(true);
  });

  it.each([
    ["not configured", {}, session()],
    ["config missing", undefined, session()],
    ["incomplete config", { newsletterFiling: { cwd } }, session()],
    ["unknown session", config, undefined],
    ["ordinary session in the folder", config, { cwd }],
    ["another automation", config, session({ automationRun: { name: "other", scope: "folder" } })],
    ["global automation of the same name", config, session({ automationRun: { name: "news", scope: "global" } })],
    ["same name in another folder", config, session({ cwd: other })],
    ["folder gone", { newsletterFiling: { cwd: join(cwd, "gone"), automation: "news" } }, session()],
  ])("refuses: %s", async (_l, c, s) => {
    expect(await mayFileNewsletters(c, s)).toBe(false);
  });
});
