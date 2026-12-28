#!/usr/bin/env node
/**
 * Opens the BUILT client in a real browser and fails when it does not start. A wrong chunk order leaves a blank page
 * while every file-level chunk test passes, so only a browser can tell.
 *
 *   node packages/client/scripts/boot-check.mjs [--dist <dir>] [--browser chromium|webkit|firefox] [--timeout <ms>]
 *
 * Serves `dist/` on a free loopback port and answers every `/api` and `/ws` request with 404. Cases:
 *   1. the dashboard shell renders with no uncaught error;
 *   2. every specifier of the host import map loads, and a React hook works through it;
 *   3. a Monaco editor with JSON content and its two workers run.
 * All under the strict policy with Trusted Types enforced; any policy violation fails the check. Policy and import map
 * come from the server's own code, not from copies.
 *
 * Exit 0 = all cases pass, 1 = the problems are listed on stderr.
 * See change: upgrade-build-toolchain (design D3, test-plan #F1-#F3, #X1).
 */
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import * as playwright from "@playwright/test";
import { register } from "tsx/esm/api";

const packagesDir = path.resolve(import.meta.dirname, "../..");
const { values: args } = parseArgs({
  options: {
    dist: { type: "string", default: path.join(packagesDir, "client/dist") },
    browser: { type: "string", default: "chromium" },
    /** Limit of every single wait in the page. */
    timeout: { type: "string", default: "30000" },
  },
});
const dist = path.resolve(args.dist);
const timeout = Number(args.timeout);

/** Reject when `promise` takes longer than one wait may. */
async function within(promise, what) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took longer than ${timeout} ms`)), timeout);
  });
  try {
    return await Promise.race([promise, limit]);
  } finally {
    clearTimeout(timer);
  }
}

async function startServer() {
  // The server ships raw TypeScript; same loader as vite-build.mjs.
  register();
  const [{ registerCsp, cspNonceFor }, { createIndexHtmlSender }, { default: fastify }, { default: fastifyStatic }] = await Promise.all([
    import("../../server/src/auth/csp.ts"),
    import("../../server/src/lib/index-html.ts"),
    import("fastify"),
    import("@fastify/static"),
  ]);
  const app = fastify({ forceCloseConnections: true });
  registerCsp(app, "enforce", "enforce");
  const { sendIndexWithImportMap } = createIndexHtmlSender(dist, { trustedTypesMode: "enforce" });
  await app.register(fastifyStatic, { root: dist, index: false });
  app.get("/", (_request, reply) => sendIndexWithImportMap(reply, { nonce: cspNonceFor(reply) }));
  await app.listen({ host: "127.0.0.1", port: 0 });
  return { app, url: `http://127.0.0.1:${app.server.address().port}/` };
}

async function launch() {
  const type = playwright[args.browser];
  if (!type?.launch) throw new Error(`unknown browser "${args.browser}"`);
  try {
    return await type.launch({ timeout: Math.max(timeout, 60_000) }); // a cold start on a busy machine is slow
  } catch (error) {
    const reason = String(error.message).split("\n")[0];
    throw new Error(`${args.browser} did not start: ${reason}\nInstall it with: npx playwright install ${args.browser}`);
  }
}

/** Case 1. */
async function shellRenders(page, url, firstError) {
  await page.goto(url, { timeout, waitUntil: "commit" });
  const shell = page.getByTestId("header-app-bar").first().waitFor({ timeout });
  try {
    await Promise.race([shell, firstError]);
  } catch (error) {
    if (error.name !== "TimeoutError") throw error;
    const blank = await within(page.evaluate(() => !document.body?.innerText.trim()), "reading the page");
    throw new Error(blank ? "page stayed blank" : "the dashboard shell did not appear");
  }
}

/** Case 2. */
async function hostModulesLoad(page) {
  const problems = await within(
    page.evaluate(async () => {
      const { imports } = JSON.parse(document.querySelector('script[type="importmap"]').textContent);
      const failed = [];
      for (const specifier of Object.keys(imports)) {
        try {
          if (Object.keys(await import(specifier)).length === 0) failed.push(`${specifier} has no exports`);
        } catch (error) {
          failed.push(`${specifier} (${imports[specifier]}): ${error.message}`);
        }
      }
      if (failed.length > 0) return failed;
      const { createElement, useEffect, useState } = await import("react");
      const { createRoot } = await import("react-dom/client");
      const host = document.body.appendChild(document.createElement("div"));
      await new Promise((resolve) => {
        createRoot(host).render(
          createElement(function Probe() {
            const [ready, setReady] = useState(false);
            useEffect(() => (ready ? resolve() : setReady(true)), [ready]);
            return String(ready);
          }),
        );
      });
      return host.textContent === "true" ? [] : [`useState rendered "${host.textContent}"`];
    }),
    "loading the host modules",
  );
  if (problems.length > 0) throw new Error(`host modules: ${problems.join("; ")}`);
}

/** Case 3. The chunk with the worker setup is found by its worker URL: file names are hashed, exports are minified. */
async function monacoRuns(page) {
  const assets = readdirSync(path.join(dist, "assets")).filter((f) => f.endsWith(".js"));
  const setup = assets.find((f) => f.startsWith("monaco-setup-"));
  const monaco = assets.find((f) => /^monaco-(?!setup-)/.test(f));
  if (!setup || !monaco) throw new Error("no Monaco chunk in the build");
  const workers = Promise.all(
    ["editor.worker", "json.worker"].map((name) =>
      page.waitForEvent("worker", { predicate: (w) => w.url().includes(name), timeout }).catch(() => {
        throw new Error(`${name} did not start`);
      }),
    ),
  );
  workers.catch(() => {}); // awaited below; the editor may fail first
  await within(
    page.evaluate(
      async ([setupUrl, monacoUrl]) => {
        await import(setupUrl);
        const api = Object.values(await import(monacoUrl)).find((m) => typeof m?.editor?.create === "function");
        if (!api) throw new Error("the Monaco chunk does not export its API");
        const host = document.body.appendChild(document.createElement("div"));
        host.id = "boot-check-editor";
        host.style.cssText = "position:fixed;inset:0;z-index:99999";
        api.editor.create(host, { value: '{"bootCheck": 1}', language: "json" });
      },
      [`/assets/${setup}`, `/assets/${monaco}`],
    ),
    "creating the editor",
  );
  await page.locator("#boot-check-editor .view-lines", { hasText: "bootCheck" }).waitFor({ timeout });
  await workers;
}

async function check(browser, url) {
  const page = await browser.newPage();
  const problems = [];
  let fail;
  const firstError = new Promise((_, reject) => {
    fail = reject;
  });
  firstError.catch(() => {}); // only case 1 awaits it
  page.on("pageerror", (error) => {
    problems.push(`uncaught error: ${error.message}`);
    fail(new Error("the page threw before the shell rendered"));
  });
  await page.exposeFunction("__bootCheckViolation", (text) => problems.push(`policy violation: ${text}`));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      window.__bootCheckViolation(`${e.effectiveDirective} blocked ${e.blockedURI} ${e.sample}`.trim());
    });
  });

  const cases = [
    ["shell", () => shellRenders(page, url, firstError)],
    ["host modules", () => hostModulesLoad(page)],
    ["monaco", () => monacoRuns(page)],
  ];
  for (const [name, run] of cases) {
    try {
      await run();
      console.log(`boot-check: ${name} ok`);
    } catch (error) {
      problems.push(`${name}: ${error.message}`);
    }
  }
  return problems;
}

let server;
let browser;
let problems;
try {
  if (!existsSync(path.join(dist, "index.html"))) throw new Error(`no client build in ${dist}`);
  server = await startServer();
  browser = await launch();
  problems = await check(browser, server.url);
} catch (error) {
  problems = [error.message];
} finally {
  // Both, whatever happens to the first: an open listener would keep a failing check alive.
  await Promise.allSettled([browser?.close(), server?.app.close()]);
}
for (const problem of problems) console.error(`boot-check: ${problem}`);
process.exit(problems.length > 0 ? 1 : 0);
