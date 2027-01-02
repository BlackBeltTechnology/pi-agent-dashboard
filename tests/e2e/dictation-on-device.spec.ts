/**
 * L3 — the on-device engine under the strict policies, without a server (change:
 * add-dictation-plugin; test-plan #F5). Needs a harness that enforces both:
 *
 *   PI_E2E_SEED=1 PI_DASHBOARD_CSP=enforce PI_DASHBOARD_TRUSTED_TYPES=enforce docker/test-up.sh -d --build
 *
 * Skips elsewhere. Model and recognition are stand-ins (`tests/fixtures/tinyasr-stub.wat`);
 * worker, worklet, storage and policies are real. Exemplar: csp-strict-enforce.spec.ts.
 */
import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { TINYASR_FILES } from "../../packages/dictation-plugin/src/shared/engines/tinyasr-manifest.js";
import { expect, test } from "./fixtures.js";
import { cspHeaders, installCspProbe, readCspProbe, TT_DIRECTIVE } from "./helpers/csp-strict.js";
import { draft, FAKE_MIC, mic, strip } from "./helpers/dictation.js";
import { gotoDashboard, spawnFreshGitSession } from "./helpers/index.js";
import { REPO_ROOT } from "./lifecycle.js";

test.use(FAKE_MIC);

/** A gzip file of exactly `bytes` bytes: an empty body behind a long comment in the header. */
function gzipOfSize(bytes: number): Buffer {
  const plain = gzipSync(Buffer.alloc(0));
  const comment = Buffer.alloc(bytes - plain.length, "x");
  comment[comment.length - 1] = 0;
  const header = Buffer.from(plain.subarray(0, 10));
  header[3] = 0x10; // FCOMMENT
  return Buffer.concat([header, comment, plain.subarray(10)]);
}

test("#F5: preloads, then dictates while the server is unreachable, with no policy violation", async ({ page, request, context }) => {
  test.setTimeout(240_000);
  const enforcing = (await cspHeaders(await request.get("/"))).enforcing.join(" ");
  test.skip(!enforcing.includes("'nonce-") || !enforcing.includes(TT_DIRECTIVE), "harness does not enforce CSP and Trusted Types");

  await installCspProbe(page);
  await page.addInitScript(() => localStorage.setItem("pi-dictation-device", JSON.stringify({ engine: "tinyasr", language: "en" })));
  await page.route("**/api/plugins/dictation/status*", (route) => route.fulfill({ json: { engines: { tinyasr: { state: "ready" } } } }));
  await page.route("**/api/plugins/dictation/assets/**", (route) => {
    const name = decodeURIComponent(path.posix.basename(new URL(route.request().url()).pathname));
    return route.fulfill({ body: gzipOfSize(TINYASR_FILES[name]!.bytes), contentType: "application/octet-stream" });
  });
  let wasmUrl = "";
  await page.route("**/assets/tinyasr*.wasm", (route) => {
    wasmUrl = route.request().url();
    return route.fulfill({ body: fs.readFileSync(path.join(REPO_ROOT, "tests/fixtures/tinyasr-stub.wasm")), contentType: "application/wasm" });
  });

  await gotoDashboard(page, "/settings/plugins/dictation");
  await page.getByTestId("dictation-engine").selectOption("tinyasr");
  await page.getByTestId("dictation-load-here").click();
  await expect(page.getByText("Ready on this device, also without the server.")).toBeVisible({ timeout: 60_000 });
  expect(await readCspProbe(page)).toEqual([]);

  const card = await spawnFreshGitSession(page);
  await card.click();
  await expect(draft(page)).toBeVisible({ timeout: 30_000 });
  // From here on the browser talks to the real server. Any route, also one of `gotoDashboard`,
  // turns the HTTP cache off, so they all go before the page loads its scripts again.
  await page.unrouteAll({ behavior: "wait" });
  // Playwright reports no request for a worklet module, so the page notes when one has loaded.
  await page.addInitScript(() => {
    const { addModule } = AudioWorklet.prototype;
    AudioWorklet.prototype.addModule = async function (...args) {
      await addModule.apply(this, args);
      performance.mark("worklet-loaded");
    };
  });
  const worker = page.waitForResponse((r) => /tinyasr-worker-.*\.js$/.test(r.url()), { timeout: 60_000 }).then((r) => r.finished());
  await page.reload();
  await expect(mic(page)).toHaveAttribute("data-phase", "idle", { timeout: 30_000 });
  await worker;
  await expect.poll(() => page.evaluate(() => performance.getEntriesByName("worklet-loaded").length)).toBeGreaterThan(0);

  const asked: string[] = [];
  await context.setOffline(true);
  page.on("request", (r) => asked.push(r.url()));
  page.on("websocket", (ws) => asked.push(ws.url()));
  await mic(page).click();
  await expect(strip(page)).toContainText("run the", { timeout: 30_000 });
  await mic(page).click();
  await expect(draft(page)).toHaveValue("run the tests", { timeout: 15_000 });
  // Cached scripts of the page itself are not a request to the server; nothing else of this plugin may be asked for.
  expect(asked.filter((url) => url.includes("dictation") || url.endsWith(".wasm") || url.includes("soniox"))).toEqual([]);
  await context.setOffline(false);

  expect(await readCspProbe(page), "violations").toEqual([]);
  const real = await page.evaluate(async (url) => {
    const bytes = await (await fetch(url)).arrayBuffer();
    return { bytes: bytes.byteLength, compiled: (await WebAssembly.compile(bytes)) instanceof WebAssembly.Module };
  }, wasmUrl);
  expect(real.compiled).toBe(true);
  expect(real.bytes, "the vendored build, not the stand-in").toBeGreaterThan(500_000);
  // In its own task: while `evaluate` itself runs, DevTools lifts the ban on eval.
  const evalBlocked = await page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        setTimeout(() => {
          try {
            (0, eval)("1");
            resolve(false);
          } catch {
            resolve(true);
          }
        });
      }),
  );
  expect(evalBlocked).toBe(true);
});
