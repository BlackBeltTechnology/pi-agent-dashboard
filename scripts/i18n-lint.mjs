#!/usr/bin/env node
import { execSync } from "node:child_process";
// i18n lint (D6). Flags likely-hardcoded user-facing strings that are not
// wrapped in a translator. Heuristic ripgrep-style scan over client + plugin
// sources. Advisory by default; pass --strict to exit non-zero on hits.
// Usage: node scripts/i18n-lint.mjs [--strict] [glob...]
import fs from "node:fs";

const STRICT = process.argv.includes("--strict");
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const roots = args.length
  ? args
  : ["packages/client/src", ...listPluginSrc()];

function listPluginSrc() {
  try {
    return execSync(
      "find packages -maxdepth 2 -type d -path '*plugin*/src' -not -path '*/node_modules/*'",
      { encoding: "utf8" },
    )
      .trim()
      .split("\n")
      .filter(Boolean)
      // demo-plugin ships example/scaffold code, not shipped UI.
      .filter((p) => !/demo-plugin/.test(p));
  } catch {
    return [];
  }
}

// Files that are dead code (retained but no longer wired into any barrel /
// rendered surface) — excluded from the shipped-UI scan.
const DEAD_CODE = [/flows-plugin\/src\/client\/FlowsCommandRoutes\.tsx$/];

// Not SPA UI: the loopback OAuth callback's completion page is served by a
// bare node:http listener to the SYSTEM browser, outside the client and its
// i18n runtime. Plugins override it via `successHtml`.
// See change: expose-plugin-credential-and-oauth-seams (D5).
const NON_SPA_PAGES = [/dashboard-plugin-runtime\/src\/server\/loopback-callback\.ts$/];

function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) {
      // Skip build/test dirs, plus scaffold/demo packages that ship example
      // code rather than shipped UI (not user-facing).
      //
      // mcp-server-plugin is headless — it has no client entry and renders
      // nothing. Its strings are JSON-RPC protocol messages sent to MCP
      // clients, i.e. an API contract that MUST NOT be translated: a client
      // parses them. See change: add-dashboard-mcp-server.
      //
      // browser-plugin's relay/vendor/ is VERBATIM upstream playwright-core
      // code (Apache-2.0, see vendor/NOTICE) — never edited, and its
      // `throw new Error(...)` strings are a wire protocol the CDP client
      // parses (task 2.3 asserts the exact upstream reason strings). Not UI.
      //
      // browser-plugin/src/server/ is the plugin's REST/WS API surface: its
      // `message` fields are RESPONSE PAYLOADS (the client translates its own
      // copy by the machine-readable `reason` code) and its strings name the
      // vendor's CDP error contract, so translating them would break the
      // contract. Same rationale as mcp-server-plugin below. The plugin's
      // CLIENT subtree stays scanned — that is where UI copy lives.
      // See change: add-browser-relay.
      //
      // mcp-client-plugin/src/core is host-free logic (no React) shared with
      // the hostless apple-tools installer; its `message:` strings are
      // diagnostics returned as data, never rendered copy. The plugin's client
      // entry is still scanned. See change: extract-mcp-client-plugin.
      //
      // keycloak-resolver-plugin/src/server + fixture-policy-plugin are
      // server-only identity code. Their `throw new Error(...)` strings are
      // OIDC/protocol diagnostics surfaced via generic error banners + logs,
      // never UI copy — same rationale as mcp-server-plugin. The keycloak
      // plugin's CLIENT subtree (the D16 login-provider component) DOES ship
      // UI copy and stays scanned. See change: add-multi-user-identity-plane.
      // gmail-plugin/src/{server,bridge}: bridge strings are MODEL-FACING tool
      // text (an agent contract, not UI); server strings are OAuth-flow prompt
      // payloads + REST error payloads whose machine code the client maps to
      // its own translated copy. The client subtree stays scanned.
      // See change: add-gmail-plugin.
      // google-plugin/src/{server,bridge}: same split as gmail (OAuth-flow prompt payloads, REST error
      // codes, model-facing tool text); the client subtree stays scanned. See change: add-google-connect.
      //
      // obs-studio-plugin/src/(core|bin|server)/ is the `pi-obs` CLI (agent-
      // and terminal-facing diagnostics, `--json` payloads) and the panel's
      // REST payloads (machine `error` codes; the client renders its own
      // translated copy) plus the standalone page shell, whose strings come
      // from the catalog at runtime. The client subtree stays scanned.
      // See change: add-obs-studio-plugin.
      //
      // agent-teams-plugin/src/{server,bridge}: MODEL-FACING text — tool
      // descriptions/results, mail envelopes, notices and error codes the lead
      // and teammates (LLMs) read; an agent contract, not UI copy. The client
      // subtree stays scanned. See change: add-agent-teams-core.
      //
      // client/src/specimens/fixtures: welcome-tutorial fixtures — the payloads a
      // server / agent sends (an `ask_user` question's `message`, session names),
      // i.e. data the real components render verbatim, never UI copy of their own.
      // The specimen entries/provider next to them stay scanned.
      // See change: add-welcome-tutorial (task 5.3).
      if (
        /node_modules|__tests__|\.test\.|dist|templates|demo-plugin|dashboard-plugin-skill|mcp-server-plugin|keycloak-resolver-plugin\/src\/server|fixture-policy-plugin|browser-plugin\/src\/server|mcp-client-plugin\/src\/core|gmail-plugin\/src\/(server|bridge)|google-plugin\/src\/(server|bridge)|obs-studio-plugin\/src\/(core|bin|server)|agent-teams-plugin\/src\/(server|bridge)|client\/src\/specimens\/fixtures/.test(
          p,
        )
      )
        continue;
      out.push(...walk(p));
    } else if (
      /\.(tsx?|jsx?)$/.test(e.name) &&
      !/\.test\.|i18n(-|\.)/.test(e.name) &&
      !DEAD_CODE.some((re) => re.test(p)) &&
      !NON_SPA_PAGES.some((re) => re.test(p))
    ) {
      out.push(p);
    }
  }
  return out;
}

// Developer-only throw messages (contract violations, fetch diagnostics) are
// NOT user-facing copy — they surface via generic error banners, never as UI
// text. Excluded from the throw check.
const TECH_THROW =
  /HTTP |failed:|must be rendered|no default export|not wired|<[A-Z]\w+>|\$\{res\b|\bstatus\b/;

// Patterns for likely user-facing hardcoded text.
const JSX_TEXT = />\s*[A-Z][A-Za-z][A-Za-z ,'".!?]{3,}</; // >Some Words<
const ATTR = /\b(placeholder|aria-label|title|alt)\s*=\s*["'][A-Z][^"']{2,}["']/;
const THROW = /throw new Error\(\s*["'`][A-Z][^"'`]{4,}/;
const MSG = /\bmessage:\s*["'`][A-Z][^"'`]{4,}/;

const hits = [];
for (const root of roots) {
  if (!fs.existsSync(root)) continue;
  for (const file of walk(root)) {
    const lines = fs.readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      // Skip lines already wrapped in a translator.
      if (/\b(t|i18nT)\(/.test(line)) return;
      let kind = null;
      if (ATTR.test(line)) kind = "attr";
      else if (THROW.test(line) && !TECH_THROW.test(line)) kind = "throw";
      else if (MSG.test(line)) kind = "message";
      else if (
        JSX_TEXT.test(line) &&
        !/https?:\/\/|import |from ["']|=>|Promise<|Array<|Record<|: [A-Z]\w+</.test(line) &&
        // Proper-noun identifiers rendered in <code> are intentionally literal.
        !/<code[ >]/.test(line)
      )
        kind = "jsx-text";
      if (kind) hits.push({ file, line: i + 1, kind, text: line.trim().slice(0, 100) });
    });
  }
}

if (hits.length === 0) {
  console.log("\u2713 i18n lint: no hardcoded user-facing strings found");
  process.exit(0);
}
const byKind = {};
for (const h of hits) byKind[h.kind] = (byKind[h.kind] || 0) + 1;
console.log(`i18n lint: ${hits.length} candidate hardcoded string(s)`);
console.log("by kind:", JSON.stringify(byKind));
for (const h of hits.slice(0, 60)) {
  console.log(`  ${h.file}:${h.line} [${h.kind}] ${h.text}`);
}
if (hits.length > 60) console.log(`  \u2026 and ${hits.length - 60} more`);
process.exit(STRICT ? 1 : 0);
