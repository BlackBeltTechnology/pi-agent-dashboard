import { describe, expect, it } from "vitest";
import { type CliSignInRemoteType, type CliSignInTool, cliSignInEnding, ghScopesCovered, isAllowedSignInLink } from "../cli-sign-in.js";

// test-plan #E8. See change: add-mid-turn-tool-oauth (D5).
const rows: [CliSignInTool, string, CliSignInRemoteType | undefined, boolean][] = [
  ["gh", "https://github.com/login/device", undefined, true],
  ["gh", "https://github.com/login/device/x", undefined, false],
  ["gh", "https://github.com/login/device?next=1", undefined, false],
  ["gh", "http://github.com/login/device", undefined, false],
  ["gcloud", "https://accounts.google.com/o/oauth2/auth?state=a", undefined, true],
  ["gcloud", "https://accounts.google.com:8443/o", undefined, false],
  ["gcloud", "https://evil@accounts.google.com/o", undefined, false],
  ["gcloud", "https://accounts.google.com.evil.test/o", undefined, false],
  ["gcloud-adc", "https://accounts.google.com/o/oauth2/auth", undefined, true],
  ["gcloud-adc", "https://www.npmjs.com/login", undefined, false],
  ["npm", "https://www.npmjs.com/login?next=/login/cli/1", undefined, true],
  ["npm", "https://registry.npmjs.org/login", undefined, false],
  ["npm", "https://github.com/login/device", undefined, false],
  ["wrangler", "https://dash.cloudflare.com/oauth2/auth", undefined, true],
  ["wrangler", "http://dash.cloudflare.com/oauth2/auth", undefined, false],
  ["rclone", "https://www.dropbox.com/oauth2/authorize", "dropbox", true],
  ["rclone", "https://login.microsoftonline.com/common/oauth2", "onedrive", true],
  ["rclone", "https://account.box.com/api/oauth2/authorize", "box", true],
  ["rclone", "https://accounts.google.com/o/oauth2/auth", "drive", true],
  ["rclone", "https://www.dropbox.com/oauth2/authorize", "drive", false],
  ["rclone", "https://www.dropbox.com/oauth2/authorize", undefined, false],
  ["npm", "javascript:alert(1)", undefined, false],
  ["npm", "", undefined, false],
];

describe("isAllowedSignInLink", () => {
  it.each(rows)("%s %s (%s) → %s", (tool, link, remoteType, expected) => {
    expect(isAllowedSignInLink(tool, link, remoteType)).toBe(expected);
  });
});

describe("ghScopesCovered", () => {
  it("knows that broader access includes narrower", () => {
    expect(ghScopesCovered(["repo", "admin:org"], ["read:org", "write:org"])).toBe(true);
    expect(ghScopesCovered(["project", "write:packages"], ["read:project", "read:packages"])).toBe(true);
    expect(ghScopesCovered(["repo", "read:org"], ["write:org"])).toBe(false);
    expect(ghScopesCovered(["write:packages"], ["delete:packages"])).toBe(false);
  });
});

it("folds every outcome into one of the card's four endings", () => {
  expect((["signed_in", "aborted", "cancelled", "expired", "port_in_use", "unexpected_output"] as const).map(cliSignInEnding)).toEqual([
    "signed_in",
    "cancelled",
    "cancelled",
    "expired",
    "failed",
    "failed",
  ]);
});
