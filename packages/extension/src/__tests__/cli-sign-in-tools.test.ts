import { describe, expect, it } from "vitest";
import { ENTRIES, parseRequest, type SignInRequest } from "../cli-sign-in/entries.js";
import { lastAddress, signInKit } from "./helpers/cli-sign-in-kit.js";

// One entry per tool, against the fake login program. See change: add-mid-turn-tool-oauth (D1, D2, D6).

describe("each supported tool signs in (#E1)", () => {
  it("gh: shows the code and GitHub's device page", async () => {
    const kit = await signInKit();
    const run = kit.run({ tool: "gh" });
    expect(await run.step(1)).toMatchObject({ step: 1, kind: "code", link: "https://github.com/login/device", code: "8F4K-2QJT" });
    kit.approve("gh");
    expect(await run.result).toEqual({ outcome: "signed_in", account: "dana-k" });
  });

  it("npm: shows the link, and runs against the public registry", async () => {
    const kit = await signInKit();
    const run = kit.run({ tool: "npm" });
    expect(await run.step(1)).toMatchObject({ kind: "link", link: "https://www.npmjs.com/login?next=/login/cli/1" });
    kit.approve("npm");
    expect(await run.result).toEqual({ outcome: "signed_in", account: "dana-k" });
    expect(kit.logins()[0]?.line).toContain("--registry=https://registry.npmjs.org/");
  });

  it("gcloud: takes the code back", async () => {
    const kit = await signInKit();
    const run = kit.run({ tool: "gcloud" });
    expect((await run.step(1)).kind).toBe("pasted-code");
    run.value("4/good");
    expect(await run.result).toEqual({ outcome: "signed_in", account: "dana@northwind.dev" });
  });

  it("gcloud-adc: takes the code back and names no account", async () => {
    const kit = await signInKit();
    const run = kit.run({ tool: "gcloud-adc" });
    await run.step(1);
    run.value("4/good");
    expect(await run.result).toEqual({ outcome: "signed_in" });
  });

  it("rclone: shows the provider's page behind its local link, and takes the address back", async () => {
    const kit = await signInKit();
    const run = kit.run({ tool: "rclone", remote: "box1" });
    const step = await run.step(1);
    expect(step.kind).toBe("pasted-address");
    expect(step.link).toMatch(/^https:\/\/www\.dropbox\.com\/oauth2\/authorize\?/);
    run.value(lastAddress(step.link as string));
    expect(await run.result).toEqual({ outcome: "signed_in", account: "box1" });
  });

  it("wrangler: takes the address back, and shows the time the tool itself allows", async () => {
    const kit = await signInKit();
    const run = kit.run({ tool: "wrangler" });
    const step = await run.step(1);
    expect(step.remainingMs).toBeGreaterThan(60_000);
    expect(step.remainingMs).toBeLessThanOrEqual(120_000);
    run.value(lastAddress(step.link as string));
    expect(await run.result).toEqual({ outcome: "signed_in", account: "dana@northwind.dev" });
  });

  it("wrangler: falls back to npx with the pinned registry", async () => {
    const kit = await signInKit(["npx"]);
    const run = kit.run({ tool: "wrangler" });
    const step = await run.step(1);
    // The browser on the session's own computer: the tool finishes without a paste.
    await fetch(lastAddress(step.link as string, "[::1]"), { redirect: "manual" });
    expect((await run.result).outcome).toBe("signed_in");
    expect(kit.logins()[0]).toMatchObject({ tool: "npx", line: "--yes --registry=https://registry.npmjs.org/ wrangler@4 login --browser=false" });
  });
});

describe("parseRequest: a closed rule for every argument", () => {
  it.each([
    [{ tool: "aws" }],
    [{ tool: "gh; rm" }],
    [{}],
    [{ tool: "gh", scopes: ["admin:everything"] }],
    [{ tool: "gh", scopes: "workflow" }],
    [{ tool: "npm", scopes: ["workflow"] }],
    [{ tool: "gcloud", account: "--configuration=a@b.com" }],
    [{ tool: "gcloud", account: "a@b.com & calc" }],
    [{ tool: "gcloud-adc", account: "a@b.com" }],
    [{ tool: "rclone" }],
    [{ tool: "rclone", remote: "-v" }],
    [{ tool: "rclone", remote: "a:b" }],
    [{ tool: "gh", remote: "box1" }],
  ])("refuses %j", (raw) => {
    expect(parseRequest(raw)).toHaveProperty("error");
  });

  it("accepts the supported ones", () => {
    expect(parseRequest({ tool: "gh", scopes: ["workflow", "workflow"] })).toEqual({ tool: "gh", scopes: ["workflow"] });
    expect(parseRequest({ tool: "gcloud", account: "dana@northwind.dev" })).toEqual({ tool: "gcloud", account: "dana@northwind.dev" });
    expect(parseRequest({ tool: "rclone", remote: "my backup" })).toEqual({ tool: "rclone", remote: "my backup" });
  });
});

describe("more GitHub access (#E2)", () => {
  it("asks only for access gh does not have, and keeps the account", async () => {
    const kit = await signInKit();
    kit.setState({ gh: { login: "dana-k", scopes: "repo, admin:org" } });
    expect(await kit.run({ tool: "gh", scopes: ["read:org"] }).result).toEqual({ outcome: "already_signed_in", account: "dana-k" });
    expect(kit.logins()).toEqual([]);

    const run = kit.run({ tool: "gh", scopes: ["workflow"] });
    expect(await run.step(1)).toMatchObject({ kind: "code", scopes: ["workflow"] });
    kit.approve("gh");
    expect(await run.result).toEqual({ outcome: "signed_in", account: "dana-k" });
    expect(kit.logins().map((c) => c.line)).toEqual(["auth refresh --hostname github.com --scopes workflow --clipboard=false"]);
  });
});

describe("extra arguments (#E3)", () => {
  it("starts a login for a named account only", async () => {
    const kit = await signInKit();
    kit.setState({ gcloud: ["other@x.dev"] });
    const run = kit.run({ tool: "gcloud", account: "dana@northwind.dev" });
    expect((await run.step(1)).account).toBe("dana@northwind.dev");
    run.stop("cancelled");
    expect((await run.result).outcome).toBe("cancelled");
    expect(kit.logins()[0]?.line).toBe("auth login dana@northwind.dev --force --no-launch-browser");
  });

  it.each(["missing", "s3remote"])("refuses the rclone remote %s without a login", async (remote) => {
    const kit = await signInKit();
    kit.setState({ remotes: { box1: "dropbox", s3remote: "s3" } });
    const run = kit.run({ tool: "rclone", remote });
    expect((await run.result).outcome).toBe("refused");
    expect(run.opened).toBe(0);
    expect(kit.logins()).toEqual([]);
  });
});

describe("a login starts only when it is needed (#E4)", () => {
  const signedIn: [SignInRequest, Record<string, unknown>, string | undefined][] = [
    [{ tool: "gh" }, { gh: { login: "dana-k", scopes: "repo" } }, "dana-k"],
    [{ tool: "npm" }, { npm: "dana-k" }, "dana-k"],
    [{ tool: "gcloud" }, { gcloud: ["a@x.dev"] }, "a@x.dev"],
    [{ tool: "gcloud-adc" }, { adc: true }, undefined],
    [{ tool: "rclone", remote: "box1" }, { rclone: ["box1"] }, "box1"],
    [{ tool: "wrangler" }, { wrangler: "dana@northwind.dev" }, "dana@northwind.dev"],
  ];
  it.each(signedIn)("%j with a working login", async (request, state, account) => {
    const kit = await signInKit();
    kit.setState(state);
    const run = kit.run(request);
    expect(await run.result).toEqual({ outcome: "already_signed_in", ...(account ? { account } : {}) });
    expect(run.opened).toBe(0);
    expect(kit.logins()).toEqual([]);
  });

  it.each([
    ["gh", "GH_TOKEN"],
    ["gcloud-adc", "GOOGLE_APPLICATION_CREDENTIALS"],
    ["wrangler", "CLOUDFLARE_API_TOKEN"],
  ] as const)("%s with %s in the environment", async (tool, name) => {
    const kit = await signInKit();
    expect(await kit.run({ tool }, { env: { ...kit.env, [name]: "x" } }).result).toEqual({ outcome: "token_in_environment" });
    expect(kit.calls()).toEqual([]);
  });

  it("answers tool_missing for a program that is not installed", async () => {
    const kit = await signInKit([]);
    expect(await kit.run({ tool: "rclone", remote: "box1" }).result).toEqual({ outcome: "tool_missing" });
    expect(await kit.run({ tool: "wrangler" }).result).toEqual({ outcome: "tool_missing" });
  });
});

describe("Google Cloud's active account stays (#E5)", () => {
  it.each([
    ["an active account", { default: "a@x.dev" }, "a@x.dev"],
    ["no active account", { default: null }, "b@x.dev"],
  ])("with %s", async (_name, configurations, expected) => {
    const kit = await signInKit();
    kit.setState({ gcloud: configurations.default ? [configurations.default] : [], configurations: { ...configurations, "pi-cli-signin-mine": null } });
    const run = kit.run({ tool: "gcloud", account: "b@x.dev" });
    await run.step(1);
    run.value("4/good");
    expect(await run.result).toEqual({ outcome: "signed_in", account: "b@x.dev" });
    expect(kit.state().configurations).toEqual({ default: expected, "pi-cli-signin-mine": null });
  });
});

it("gcloud: an account that could not be made active is not reported as signed in", async () => {
  const kit = await signInKit();
  kit.setState({ setAccountFails: true });
  const run = kit.run({ tool: "gcloud" });
  await run.step(1);
  run.value("4/good");
  expect(await run.result).toEqual({ outcome: "failed" });
});

it("gcloud: finds the one working login behind several old ones", async () => {
  const kit = await signInKit();
  const old = ["a", "b", "c", "d", "e", "f"].map((n) => `${n}@x.dev`);
  kit.setState({ gcloud: [...old, "works@x.dev"], expired: old });
  expect(await kit.run({ tool: "gcloud" }).result).toEqual({ outcome: "already_signed_in", account: "works@x.dev" });
});

describe("wrong input", () => {
  it.each([undefined, "dana@northwind.dev"])("gcloud: a refused code gives a new link and keeps the end time (account %s, #X4)", async (account) => {
    const kit = await signInKit();
    const run = kit.run({ tool: "gcloud", ...(account ? { account } : {}) });
    const first = await run.step(1);
    run.value("4/bad");
    const second = await run.step(2);
    expect(second).toMatchObject({ step: 2, kind: "pasted-code", error: "refused-code" });
    expect(second.account).toBe(account);
    expect(second.link).not.toBe(first.link);
    expect(second.remainingMs).toBeLessThan(first.remainingMs);
    run.value("4/good");
    expect((await run.result).outcome).toBe("signed_in");
  });

  it("rclone: a wrong address reaches nothing and the same login waits on (#X5)", async () => {
    const kit = await signInKit();
    const run = kit.run({ tool: "rclone", remote: "box1" });
    const { link } = await run.step(1);
    run.value(lastAddress(link as string).replace(/state=.*/, "state=wrong"));
    expect(await run.step(2)).toMatchObject({ error: "wrong-address", link });
    run.value(lastAddress(link as string));
    expect((await run.result).outcome).toBe("signed_in");
    expect(kit.logins()).toHaveLength(1);
  });

  it("drops a second answer to the same step and an answer to an older one", async () => {
    const kit = await signInKit();
    const run = kit.run({ tool: "gcloud" });
    await run.step(1);
    run.value("4/bad");
    run.value("4/good");
    await run.step(2);
    run.answer({ step: 1, value: "4/good" });
    run.value("4/good");
    expect((await run.result).outcome).toBe("signed_in");
    expect(kit.logins()).toHaveLength(2);
  });
});

it("has an entry for every tool, and only gcloud's own login uses a temporary configuration", () => {
  expect(Object.entries(ENTRIES).filter(([, e]) => e.temporaryConfiguration).map(([t]) => t)).toEqual(["gcloud"]);
});
