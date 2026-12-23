#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# pi-dashboard TEST entrypoint — wraps the base entrypoint with:
#   1. A path-parity overlay so ${HOST_CWD} is writable inside the container
#      while host files stay untouched (writes land in a throwaway tmpfs).
#   2. A fail-fast smoke check (HTTP /api/health + one WS connect) that exits
#      non-zero before a human is directed to a browser.
#
# TEST_COPY_MODE=1 swaps the overlay for a plain `cp -a` onto a tmpfs — no
# CAP_SYS_ADMIN needed (for locked-down hosts). Slower, RAM-heavy on big trees.
#
# See openspec change docker-test-harness, design.md (Decisions 3 + 4).
# ---------------------------------------------------------------------------
set -euo pipefail

# Trust every repo in this disposable, RAM-backed container. `/fixtures-src` is
# BIND-MOUNTED from the host workspace (compose.test.yml) and the test-entrypoint
# `cp -a`s it into /fixtures, PRESERVING ownership. On Linux CI the checkout is
# owned by the `runner` uid (1001) while the harness runs as root, so every git
# command on /fixtures/sample-git died with `fatal: detected dubious ownership
# in repository` — the whole git cluster (manage-worktrees, uncommitted-
# indicator, git-panel, worktree-*) failed from it. Docker Desktop normalizes
# bind-mount ownership to root on macOS, which is why this never reproduced
# locally. `safe.directory '*'` is the standard container fix and the trust
# boundary is already the disposable harness. Idempotent: --add of an existing
# value is a no-op.
git config --system --add safe.directory '*' 2>/dev/null || true

LOWER="/mnt/test-lower"
# upper + work MUST share one filesystem (overlayfs requirement) — both live
# under the single /mnt/test-overlay tmpfs declared in compose.test.yml.
UPPER="/mnt/test-overlay/upper"
WORK="/mnt/test-overlay/work"

# --- 1. Path-parity mount --------------------------------------------------
if [ -n "${HOST_CWD:-}" ]; then
  mkdir -p "${HOST_CWD}"
  if [ "${TEST_COPY_MODE:-}" = "1" ]; then
    # Copy-mode fallback: no overlay, no capability. ${HOST_CWD} is a tmpfs
    # (declared in compose.test.yml) so the copy never touches the host.
    echo "[test-entrypoint] TEST_COPY_MODE=1 → cp -a ${LOWER}/. ${HOST_CWD}"
    # Fail fast: a failed workspace copy means the QA run can't proceed.
    cp -a "${LOWER}/." "${HOST_CWD}/"
  else
    echo "[test-entrypoint] overlay ${LOWER} (ro) + tmpfs upper → ${HOST_CWD}"
    mkdir -p "${UPPER}" "${WORK}"
    mount -t overlay overlay \
      -o "lowerdir=${LOWER},upperdir=${UPPER},workdir=${WORK}" \
      "${HOST_CWD}"
  fi
else
  echo "[test-entrypoint] HOST_CWD unset → no path-parity mount (fixtures only)"
fi

# --- 1b. Materialize VCS fixtures as real repos (ephemeral tmpfs) ----------
if [ -d /fixtures-src ] && [ -d /fixtures ]; then
  cp -a /fixtures-src/. /fixtures/ 2>/dev/null || true
  export GIT_AUTHOR_NAME="pi-test" GIT_AUTHOR_EMAIL="pi-test@localhost"
  export GIT_COMMITTER_NAME="pi-test" GIT_COMMITTER_EMAIL="pi-test@localhost"
  # git-init the baked VCS fixtures (sample-git + the worktree-init hook
  # fixtures for change friendlier-worktree-init). Each becomes a real repo so
  # init-status resolves its declared `.pi/settings.json#worktreeInit` hook.
  for fx in sample-git sample-hook-ok sample-hook-fail; do
    if [ -d "/fixtures/${fx}" ] && ! [ -d "/fixtures/${fx}/.git" ]; then
      ( cd "/fixtures/${fx}" \
        && git init -q \
        && git add -A \
        && git commit -q -m "initial fixture commit" ) \
        && echo "[test-entrypoint] git fixture ready: /fixtures/${fx}"
    fi
  done

  # Submodule states for the checkout-root resolver (change:
  # add-git-checkout-root-resolver). `dirname(--git-common-dir)` derived a
  # phantom `<super>/.git/modules/models` for both of these, so the folder card
  # was headed at a path that does not exist. Built here, not baked, because a
  # submodule's gitlink cannot survive a plain `cp -a` of a non-repo tree.
  #
  #   /fixtures/submodule-src   the repo that becomes the submodule
  #   /fixtures/super           superproject
  #   /fixtures/super/models/sub  the SUBMODULE checkout (carries its own .pi/)
  #   /fixtures/sub-worktree    a linked worktree OF that submodule
  #
  # `-c protocol.file.allow=always` is required for a local-path `submodule
  # add` (git refuses it by default since CVE-2022-39253).
  # Sentinel is the LAST artifact written, not the first: `git init` creates
  # `/fixtures/super/.git` BEFORE `submodule add` runs, so guarding on it would
  # read a run that failed at `submodule add` as complete and never retry.
  if [ ! -d /fixtures/sub-worktree ]; then
    mkdir -p /fixtures/submodule-src/.pi
    printf '# Submodule fixture\n' > /fixtures/submodule-src/README.md
    printf '{}\n' > /fixtures/submodule-src/.pi/settings.json
    ( cd /fixtures/submodule-src \
      && git init -q \
      && git add -A \
      && git commit -q -m "submodule fixture" ) || true

    mkdir -p /fixtures/super
    ( cd /fixtures/super \
      && git init -q \
      && printf '# Superproject fixture\n' > README.md \
      && git add -A \
      && git commit -q -m "super fixture" \
      && git -c protocol.file.allow=always submodule add -q /fixtures/submodule-src models/sub \
      && git commit -q -m "add submodule" ) || true

    if [ -d /fixtures/super/models/sub ]; then
      ( cd /fixtures/super/models/sub \
        && git worktree add -q -b subwt /fixtures/sub-worktree ) || true
      echo "[test-entrypoint] git fixture ready: /fixtures/super/models/sub (+ /fixtures/sub-worktree)"
    fi

    # The submodule carries its own `.pi/` (that is the point of the scenario —
    # it IS a project), which makes it trust-requiring: a headless `pi --mode
    # rpc` would BLOCK on the interactive "Trust project folder?" prompt and
    # never register, so no card would ever appear. Pre-seed pi's trust store.
    TRUST_DIR="${HOME:-/home/pi}/.pi/agent"
    mkdir -p "${TRUST_DIR}"
    node -e '
      const fs = require("node:fs");
      const [p, ...cwds] = process.argv.slice(1);
      let d = {};
      try { d = JSON.parse(fs.readFileSync(p, "utf8")); } catch {}
      for (const c of cwds) d[c] = true;
      fs.writeFileSync(p, JSON.stringify(d, null, 2) + "\n");
    ' "${TRUST_DIR}/trust.json" /fixtures/super /fixtures/super/models/sub /fixtures/sub-worktree /fixtures/sample-git \
      && echo "[test-entrypoint] pre-trusted submodule fixtures (trust.json)" \
      || echo "[test-entrypoint] WARN: submodule trust seeding failed"
    # `|| echo` is not cosmetic: under `set -e` a failed write here would abort
    # the harness boot before the smoke check and fail EVERY spec, not just the
    # submodule ones. Matches the defensiveness of the git fixtures above.
  fi

  # The board drop-targeting specs need a column deep enough to overflow its
  # visible height (≥14 cards) and a 64-card column for the frame-budget
  # assertion. Generated here so 64 change directories stay out of the repo.
  # See change: fix-openspec-board-drop-targeting.
  # Sentinel is the LAST card written, not the first: a boot interrupted
  # mid-generation would otherwise look complete and leave a short fixture.
  BOARD_FX=/fixtures/openspec-board/openspec/changes
  if [ -d "/fixtures/openspec-board/openspec" ] && ! [ -d "${BOARD_FX}/board-card-64" ]; then
    for n in $(seq 1 64); do
      # Two-digit, zero-padded — `card()` in tests/e2e/helpers/openspec-board.ts
      # pads to the same width, so the names must match exactly. printf keeps
      # that contract explicit instead of resting on GNU `seq -w`.
      i=$(printf '%02d' "${n}")
      mkdir -p "${BOARD_FX}/board-card-${i}"
      printf '# Proposal - board card %s\n\n## Why\n\nBoard drop-target fixture card.\n' "${i}" \
        > "${BOARD_FX}/board-card-${i}/proposal.md"
      # One unchecked task each, so every card derives the same in-progress
      # state and the cards render at a uniform height.
      printf '# Tasks - board card %s\n\n## 1. Fixture\n\n- [ ] 1.1 Fixture card.\n' "${i}" \
        > "${BOARD_FX}/board-card-${i}/tasks.md"
    done
    echo "[test-entrypoint] board fixture ready: 64 changes in ${BOARD_FX}"
  fi

  # Ticket folder of tests/e2e/ticket-boardui.spec.ts: every state and priority plus a 1,000-ticket column, one
  # ticket changed but not committed. Best effort: a failure costs that spec only. See change: add-ticket-boardui.
  TICKET_FX=/fixtures/ticket-board
  if ! [ -d "${TICKET_FX}/.git" ]; then
    rm -rf "${TICKET_FX}"
    ( cd /app \
      && node_modules/.bin/tsx packages/ticket-boardui-plugin/src/__tests__/fixtures/write-harness-folder.ts "${TICKET_FX}" \
      && cd "${TICKET_FX}" \
      && git init -q -b main && git add -A \
      && git -c user.email=t@example.com -c user.name=t commit -qm "tickets" \
      && printf 'edited\n' >> tickets/T-2/ticket.md \
      && echo "[test-entrypoint] ticket fixture ready: ${TICKET_FX}" ) \
      || echo "[test-entrypoint] WARN: ticket fixture failed" >&2
  fi
fi

# --- 1c. E2E credential + network seed (gated; BEFORE base entrypoint) ------
# Playwright scenario specs (tests/e2e/*.spec.ts beyond smoke) need to clear
# the LandingPage onboarding gate (step 1 = providersReady) AND let the
# in-container browser — whose source IP is the docker gateway, NOT loopback —
# pass createNetworkGuard for guarded endpoints (directory listing, providers).
# Seeded here, before the base entrypoint, so seed-auth.js + config seeding
# both no-op (files already exist). Gated behind PI_E2E_SEED so manual
# test-up.sh QA stays UI-only. Disposable, RAM-backed, localhost-published
# container only — trust scoped to RFC1918 (docker SNAT gateway source IP).
if [ "${PI_E2E_SEED:-}" = "1" ]; then
  PI_DIR="${HOME:-/home/pi}/.pi"
  mkdir -p "${PI_DIR}/agent" "${PI_DIR}/dashboard"
  if [ ! -f "${PI_DIR}/agent/auth.json" ]; then
    # Fake OAuth credential for a provider with a local OAuth handler
    # (anthropic). /api/provider-auth/status reports authenticated:true →
    # providersReady true. Never valid: a spawned session registers over the
    # bridge BEFORE any model call, so card-appearance is independent of key
    # validity.
    EXP=$(( ($(date +%s) + 31536000) * 1000 ))
    printf '{"anthropic":{"type":"oauth","access":"e2e-fake","refresh":"e2e-fake","expires":%s}}\n' "${EXP}" \
      > "${PI_DIR}/agent/auth.json"
    chmod 600 "${PI_DIR}/agent/auth.json"
    echo "[test-entrypoint] PI_E2E_SEED: seeded fake anthropic oauth → auth.json"
  fi
  if [ ! -f "${PI_DIR}/dashboard/config.json" ]; then
    # `trustedNetworks` is the SOURCE field; loadConfig() merges it into the
    # derived `resolvedTrustedNetworks` that createNetworkGuard reads. Seeding
    # the derived field directly is ignored (recomputed at load).
    #
    # This USED to seed only the RFC1918 blocks on the assumption that
    # published-port traffic is always SNAT'd through a private bridge gateway
    # (Linux 172.17.x, Docker Desktop 192.168.65.x). That assumption does NOT
    # hold: on a host running a VPN/secure-DNS layer (e.g. Cloudflare WARP) the
    # peer address the container observes for host traffic can be a PUBLIC
    # address (observed: 172.67.221.13 — outside 172.16.0.0/12, which spans only
    # 172.16-172.31). Every browser request then failed createNetworkGuard, so
    # the UI rendered "Network not allowed" + "Server offline" and every
    # scenario spec died in `pinDirectory` — nondeterministically, depending on
    # the host's network stack.
    #
    # The trust boundary here is the CONTAINER, not the IP range: this is a
    # disposable, RAM-backed, localhost-published test container seeded with a
    # fake credential, and it is torn down (with volumes) after the run. So the
    # seed trusts any peer by default. Override with PI_E2E_TRUSTED_NETWORKS
    # (comma-separated) to narrow it on a host where RFC1918 does hold.
    # `defaultModel` makes the bridge call pi.setModel(faux/faux-1) on each
    # brand-new UI-spawned session (bridge-default-model-gate) so the round-trip
    # specs reach a key-free model with no --model flag.
    # `modelProxy` enabled + one seeded proxy API key so the OAuth-filter E2E
    # spec (tests/e2e/model-proxy-oauth-filter.spec.ts) can auth to /v1/*. Key
    # cleartext is a fixed constant shared with the spec (E2E_PROXY_KEY below);
    # stored hash = sha256(cleartext). Disposable localhost container only.
    # See change: filter-oauth-incompatible-models.
    E2E_PROXY_KEY="pi-proxy-e2e-oauth-filter-000000000000000000000000000000"
    node -e '
      const crypto = require("node:crypto");
      const fs = require("node:fs");
      const [key, spawnStrategy, out, trusted, relayFake, chatFake, maxTerminals, confineBrowse] = process.argv.slice(1);
      const hash = crypto.createHash("sha256").update(key).digest("hex");
      const networks = (trusted || "").split(",").map((s) => s.trim()).filter(Boolean);
      const cfg = {
        spawnStrategy: spawnStrategy || "tmux",
        trustedNetworks: networks.length > 0 ? networks : ["0.0.0.0/0"],
        defaultModel: "faux/faux-1",
        modelProxy: {
          enabled: true,
          maxConcurrentStreams: 16,
          perKeyConcurrentStreams: 4,
          logRequests: false,
          apiKeys: [{ id: "e2e", label: "e2e-oauth-filter", hash, scopes: ["all"], createdAt: 0 }],
        },
        // Folder-backed work-source for the schedule.batch fan-out e2e
        // (tests/e2e/automation-fanout.spec.ts F3). The engine reads this at
        // plugin init, so it MUST be present before boot. The inbox dir is
        // seeded below. See change: automation-work-source-fanout.
        plugins: {
          automation: {
            workSources: [{ id: "e2e-inbox", dir: "/fixtures/sample-git/.pi/inbox" }],
          },
          // Opt-in plugin (defaultEnabled:false) whose `/apps/craft-<app>/` mounts are
          // restart-effective, so it must be on BEFORE boot for tests/e2e/craft-web-editor.spec.ts
          // (a restart mid-run would also drop the fixture-plugin gate for later specs).
          // See change: edit-office-in-pane-with-craft-web.
          "craft-web": { enabled: true },
        },
      };
      // ACP agents for the ACP-session specs (tests/e2e/acp-*.spec.ts): the
      // scripted fake agent from the acp-bridge tests, one entry per behaviour.
      // `qmt` is non-durable (in-process host A, the default), `qmt-durable`
      // runs under the rpc-keeper (host B). Read at config load, so seeded
      // BEFORE boot. See change: add-acp-session-driver.
      const FAKE = "/app/packages/server/src/acp-bridge/__tests__/fake-acp-agent.mjs";
      const fake = (id, name, knobs, extra) => ({
        id, name, command: "node",
        args: [FAKE, "--protocol", "1", "--knobs", JSON.stringify(knobs || {})],
        ...(extra || {}),
      });
      cfg.acpAgents = [
        fake("qmt", "QueryMT", {}),
        fake("qmt-slow", "QueryMT Slow", { delayMs: 1200 }),
        fake("qmt-perm", "QueryMT Perm", { permission: true }),
        fake("qmt-durable", "QueryMT Durable", { delayMs: 400 }, { durable: true }),
        fake("claude", "Claude Agent", {}),
      ];
      // Browser-relay e2e faucet (change: add-browser-relay, task 7.61): the
      // plugin is defaultEnabled:false, so the Fake instance only appears when
      // the config enables it BEFORE boot (the server entry seeds the fake at
      // activation). See docker/test-up.sh.
      if (relayFake === "1") cfg.plugins.browser = { enabled: true };
      // Generic opt-in faucet: comma-separated plugin manifest ids enabled BEFORE boot
      // (docs capture, change: add-public-docs-animated-tutorials D14). Unset => unchanged.
      for (const id of (process.env.PI_E2E_PLUGINS_ENABLED || "").split(",").map((s) => s.trim()).filter(Boolean)) {
        cfg.plugins[id] = { ...(cfg.plugins[id] || {}), enabled: true };
      }
      // Chat-gateway TEAM CONTROLS (change: add-chat-gateway-team-controls,
      // task 10g). Seeded BEFORE boot for the same reason as the block above:
      // pi-state is a RAM-backed tmpfs, and the plugin reads teamControls at
      // ACTIVATION, so a config written through the API later cannot reach it.
      //
      // `PI_CHAT_GATEWAY_FAKE` ALSO selects the socket-less platform
      // (packages/chat-gateway/src/adapters/fake.ts, env-guarded). The harness
      // carries no Discord credential, so without it the plugin is inert and 5
      // of the 7 L3 rows have nothing to render.
      //
      // `guildId` is REQUIRED for the delegation read. Without it the layer
      // answers `unavailable` naming "a configured teamControls.guildId" —
      // which is the OTHER branch of F2, so a spec asserting the
      // missing-PERMISSION wording needs this set (PI_CHAT_GATEWAY_FAKE=nolist
      // supplies that one).
      //
      // A BINDING is keyed by the DASHBOARD workspace id. That id is
      // server-generated, so the seed cannot invent one at runtime — instead it
      // pins a LITERAL id here and writes the matching workspace into
      // preferences.json below. Both halves must agree or the row renders
      // `team-binding-unbound-*`.
      //
      // `e2e_role_1` is mapped `control` so the roles section has something to
      // resolve: the delegation read is driven by the roles a binding maps, so
      // with no roles there is no row for F1/F2 to assert on.
      //
      // `mirrorLevel: names-only` is the level the D9 mirror rows assert.
      if (chatFake) {
        cfg.plugins["chat-gateway"] = {
          enabled: true,
          allowedRoots: ["/fixtures/sample-git"],
          teamControls: {
            guildId: "e2e_guild_1",
            ceiling: "control",
            auditRetention: 500,
            bindings: {
              ws_e2e: {
                ceiling: "control",
                mirrorLevel: "names-only",
                principals: { e2e_invoker: "observe" },
                roles: { e2e_role_1: "control" },
              },
            },
          },
        };
      }
      // Terminal-cap e2e faucet (change: harden-server-capability-bounds): a tiny global
      // PTY cap so the refusal notice is reachable in two clicks. Empty => the default 32.
      if (maxTerminals) cfg.terminals = { maxConcurrent: Number(maxTerminals) };
      // The harness browser reaches the container through the Docker port mapping, so the server
      // classifies it as a REMOTE caller; ~30 specs pin per-test dirs outside $HOME via the picker.
      // Default: browse confinement OFF. PI_E2E_BROWSE_CONFINEMENT=1 leaves it on
      // (tests/e2e/remote-browse-confinement.spec.ts). See change: harden-server-capability-bounds.
      if (confineBrowse !== "1") cfg.browse = { confineRemote: false };
      fs.writeFileSync(out, JSON.stringify(cfg) + "\n");
      if (chatFake) {
        const dir = out.replace(/\/config\.json$/, "");
        // The workspace the binding above points at. `folders` deliberately
        // straddles allowedRoots: `/fixtures/sample-git` is inside, the second
        // is outside and must render inert (F3). Minimal file is safe — the
        // loader coalesces every absent key to its default.
        fs.writeFileSync(
          dir + "/preferences.json",
          JSON.stringify({
            workspaces: [
              {
                id: "ws_e2e",
                name: "E2E Workspace",
                collapsed: false,
                folders: ["/fixtures/sample-git", "/tmp/inert-folder"],
              },
            ],
          }) + "\n",
        );
        // Three entries in known order, so the log view can be asserted
        // most-recent-first (F5). Distinct verbs keep the assertion readable.
        fs.mkdirSync(dir + "/chat-gateway", { recursive: true });
        fs.writeFileSync(
          dir + "/chat-gateway/command-log.json",
          JSON.stringify({
            entries: [
              { at: 1700000000000, principal: "e2e_invoker", channelId: "chan-1", verb: "list_sessions", outcome: "permitted" },
              { at: 1700000001000, principal: "e2e_invoker", channelId: "chan-1", verb: "send_prompt", outcome: "refused", reason: "insufficient_tier" },
              { at: 1700000002000, principal: "e2e_invoker", channelId: "chan-1", verb: "abort_run", outcome: "permitted" },
            ],
          }) + "\n",
          { mode: 0o600 },
        );
      }
    ' "${E2E_PROXY_KEY}" "${PI_SPAWN_STRATEGY:-tmux}" "${PI_DIR}/dashboard/config.json" "${PI_E2E_TRUSTED_NETWORKS:-}" "${PI_BROWSER_RELAY_FAKE:-}" "${PI_CHAT_GATEWAY_FAKE:-}" "${PI_E2E_TERMINALS_MAX_CONCURRENT:-}" "${PI_E2E_BROWSE_CONFINEMENT:-}"
    echo "[test-entrypoint] PI_E2E_SEED: seeded trustedNetworks (${PI_E2E_TRUSTED_NETWORKS:-0.0.0.0/0}) + defaultModel + modelProxy apiKey → config.json"
  fi

  # Workspace the chat-gateway binding points at, plus an inert folder outside
  # allowedRoots. Gated on the chat-gateway faucet so no other spec sees it.
  if [ -n "${PI_E2E_SEED:-}" ] && [ -n "${PI_CHAT_GATEWAY_FAKE:-}" ]; then
    mkdir -p /tmp/inert-folder
  fi

  # --- Work-source inbox seed (schedule.batch fan-out e2e) ------------------
  # Three plain files the `e2e-inbox` folder work-source drains on one fire.
  # Idempotent: only seeds when the inbox is absent/empty so a re-up does not
  # clobber in-flight state. See change: automation-work-source-fanout.
  E2E_INBOX="/fixtures/sample-git/.pi/inbox"
  if [ ! -d "${E2E_INBOX}" ] || [ -z "$(ls -A "${E2E_INBOX}" 2>/dev/null)" ]; then
    mkdir -p "${E2E_INBOX}"
    printf 'work-a\n' > "${E2E_INBOX}/a.txt"
    printf 'work-b\n' > "${E2E_INBOX}/b.txt"
    printf 'work-c\n' > "${E2E_INBOX}/c.txt"
    echo "[test-entrypoint] PI_E2E_SEED: seeded 3 work-source items → ${E2E_INBOX}"
  fi

  # --- OAuth provider seed (PI_E2E_OAUTH=1) ---------------------------------
  # `oauth-redirect-base.spec.ts` asserts on `/auth/*` routes, which only exist
  # when the server booted with at least one RESOLVABLE provider: the auth
  # plugin returns early on an empty registry, registering no route and no
  # reload hook (design D6 of config-override-oauth-redirect-base).
  #
  # The provider therefore has to be on disk BEFORE the server starts. A spec
  # cannot arrange that itself: `pi-state` is a RAM-backed tmpfs (compose.test
  # .yml), so every container start hands the server a fresh, empty `~/.pi` and
  # discards anything a previous process wrote through `PUT /api/config`. That
  # is the harness's isolation model, not a bug — so the seed goes here.
  #
  # `github` is the one built-in provider that resolves with NO network I/O
  # (static endpoints, no OIDC discovery), so this works in an offline CI box.
  #
  # `bypassUrls:["/"]` is MANDATORY and load-bearing: requests from the
  # Playwright host arrive as NON-loopback, so an armed auth gate with no bypass
  # would lock every other spec out of the shared harness. The prefix matches
  # every URL, so the gate denies nothing while still registering the routes
  # this spec needs.
  #
  # PI_E2E_OAUTH_NO_BYPASS=1 seeds `bypassUrls:[]` instead, so the gate really
  # gates: a spec asserting an EXEMPTION (the CSP report sink, WF5) would pass
  # vacuously under the blanket "/" bypass. That lane locks the Playwright host
  # out of everything else, so only the specs written for it may run there (they
  # skip when the gate is not armed for the client). See change:
  # harden-cors-and-csp-reporting.
  #
  # Opt-in only: unset (the default) leaves the harness exactly as it was.
  # See change: config-override-oauth-redirect-base.
  if [ "${PI_E2E_OAUTH:-}" = "1" ]; then
    node -e '
      const fs = require("node:fs");
      const [out, base, noBypass] = process.argv.slice(1);
      let cfg = {};
      try { cfg = JSON.parse(fs.readFileSync(out, "utf8")); } catch {}
      cfg.auth = {
        ...(cfg.auth ?? {}),
        secret: "e2e-auth-secret-32-chars-longxxxx",
        providers: { github: { clientId: "e2e-client-id", clientSecret: "e2e-client-secret" } },
        // github is a public IdP: an empty allowlist REFUSES login and rejects its sessions
        // (close-security-map-high-findings D3), so the seed must carry a non-empty list.
        allowedUsers: ["e2e-operator@example.com"],
        bypassUrls: noBypass === "1" ? [] : ["/"],
        redirectBaseUrl: base,
      };
      fs.writeFileSync(out, JSON.stringify(cfg) + "\n");
    ' "${PI_DIR}/dashboard/config.json" "${PI_E2E_OAUTH_BASE:-https://pi-e2e-a.example.com}" "${PI_E2E_OAUTH_NO_BYPASS:-}"
    # Mark the one-shot secret rotation done: ~/.pi is tmpfs, so every boot is a
    # "first" boot and `rotateSecretsOnce` would replace the KNOWN secret above,
    # making every OperatorSession cookie (tests/e2e/helpers/trust-access.ts) a
    # 401. Epoch value = REQUIRED_ROTATION_EPOCH (packages/server/src/auth/secret-rotation.ts).
    mkdir -p "${PI_DIR}/dashboard/local"
    printf '1\n' > "${PI_DIR}/dashboard/local/rotation-epoch"
    echo "[test-entrypoint] PI_E2E_OAUTH: seeded github provider + bypassUrls:$([ "${PI_E2E_OAUTH_NO_BYPASS:-}" = "1" ] && echo "[]" || echo "[/]") + redirectBaseUrl=${PI_E2E_OAUTH_BASE:-https://pi-e2e-a.example.com} → config.json"
  fi

  # --- Trust-mode seed (PI_E2E_TRUST_MODE=pair) ---------------------------------
  # Boots the harness the way issue #1082 reports it: `network.trustMode: "pair"` with LAN
  # knocks accepted and no sign-in method, so an unpaired Playwright peer (non-loopback behind
  # the published port) is refused by the network guard. VARIANT-harness faucet: it locks the
  # host out of every guarded route, so only the specs written for it may run there
  # (pair-mode-request-access.spec.ts; it skips elsewhere). Merge-only; unset = harness unchanged.
  # See change: surface-network-denial-on-health.
  if [ "${PI_E2E_TRUST_MODE:-}" = "pair" ]; then
    node -e '
      const fs = require("node:fs");
      const out = process.argv[1];
      let cfg = {};
      try { cfg = JSON.parse(fs.readFileSync(out, "utf8")); } catch {}
      cfg.network = { ...(cfg.network ?? {}), trustMode: "pair", trustModeOrigin: "operator" };
      cfg.pairing = { ...(cfg.pairing ?? {}), acceptLanRequests: true };
      fs.writeFileSync(out, JSON.stringify(cfg) + "\n");
    ' "${PI_DIR}/dashboard/config.json"
    echo "[test-entrypoint] PI_E2E_TRUST_MODE=pair: seeded network.trustMode=pair + pairing.acceptLanRequests=true → config.json"
  fi

  # --- Browse-root seed: the add-folder dialog browses `/fixtures/sample-git`, outside $HOME ---
  # `/api/browse*` only serves `$HOME` + pinned directories (harden-server-capability-bounds B8), so without a
  # pin every spec that spawns a session through the dialog stalls at `add-folders-status-path`. Merge-only.
  node -e '
    const fs = require("node:fs");
    const out = process.argv[1];
    let prefs = {};
    try { prefs = JSON.parse(fs.readFileSync(out, "utf8")); } catch {}
    const pins = new Set(prefs.pinnedDirectories ?? []);
    pins.add("/fixtures/sample-git");
    prefs.pinnedDirectories = [...pins];
    fs.mkdirSync(require("node:path").dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(prefs) + "\n");
  ' "${PI_DIR}/dashboard/preferences.json"

  # --- Runtime-delivery canary seed (change: decouple-plugins-from-core, tasks 7.5 / 8.2) ---
  # test-up.sh staged the prebuilt canary into ${HOST_CWD}/.pi-test-canary (built ONCE, hashed with the server's
  # content hasher). Copy the plugin dirs next to the other user-installed plugins and merge the staged
  # `auth.trustedPlugins` entries (empty in untrusted mode) into config.json. Never rebuilt after seeding: the pin
  # is the staged hash. Absent stage (PI_E2E_CANARY=off) = harness unchanged.
  CANARY_STAGE="${HOST_CWD:-}/.pi-test-canary"
  if [ -n "${HOST_CWD:-}" ] && [ -f "${CANARY_STAGE}/manifest.json" ]; then
    mkdir -p "${PI_DIR}/dashboard/plugins"
    cp -a "${CANARY_STAGE}/plugins/." "${PI_DIR}/dashboard/plugins/"
    # canary-trust-seed
    node -e '
      const fs = require("node:fs");
      const [out, trustFile] = process.argv.slice(1);
      let cfg = {};
      try { cfg = JSON.parse(fs.readFileSync(out, "utf8")); } catch {}
      const staged = JSON.parse(fs.readFileSync(trustFile, "utf8"));
      const ids = new Set(staged.map((e) => e.id));
      const kept = (cfg.auth?.trustedPlugins ?? []).filter((e) => !ids.has(e.id));
      if (staged.length > 0) {
        cfg.auth = { ...(cfg.auth ?? {}), trustedPlugins: [...kept, ...staged] };
        fs.mkdirSync(require("node:path").dirname(out), { recursive: true });
        fs.writeFileSync(out, JSON.stringify(cfg) + "\n");
      }
    ' "${PI_DIR}/dashboard/config.json" "${CANARY_STAGE}/auth-trust.json"
    echo "[test-entrypoint] PI_E2E_CANARY=${PI_E2E_CANARY:-trusted}: canary staged → ${PI_DIR}/dashboard/plugins ($(ls "${PI_DIR}/dashboard/plugins" | grep -c '^runtime-canary') dirs)"
  fi

  # --- Plugin lane: install the staged plugin tarballs as `pi-package` plugins (change: externalize-flows-and-subagents, 6.2) ---
  # test-up.sh (PI_E2E_PLUGIN_LANE=runtime) staged the packed flows + subagents plugins into ${HOST_CWD}/.pi-test-plugin-lane.
  # Extract each into ~/.pi/agent/npm/node_modules/<name> (the `npm:` managed layout), link its dependencies to the image's
  # own workspace (offline, and the plugin runs against THIS build's shared/runtime), and register `npm:<name>` in
  # ~/.pi/agent/settings.json#packages. Installed UNTRUSTED: the trust endpoints grant server trust + the client pin.
  LANE_STAGE="${HOST_CWD:-}/.pi-test-plugin-lane"
  if [ -n "${HOST_CWD:-}" ] && [ "$(cat "${LANE_STAGE}/lane" 2>/dev/null)" = "runtime" ]; then
    NPM_ROOT="${PI_DIR}/agent/npm/node_modules"
    mkdir -p "${NPM_ROOT}/@blackbelt-technology"
    for tgz in "${LANE_STAGE}"/tarballs/*.tgz; do
      tmp="$(mktemp -d)"
      tar -xzf "$tgz" -C "$tmp"
      name="$(node -p 'require(process.argv[1]).name' "$tmp/package/package.json")"
      rm -rf "${NPM_ROOT}/${name}"
      mv "$tmp/package" "${NPM_ROOT}/${name}"
      rm -rf "$tmp"
      node -e '
        const fs = require("node:fs");
        const path = require("node:path");
        const [pkgDir, root, settings, name, laneNpm] = process.argv.slice(1);
        const deps = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8")).dependencies ?? {};
        // Workspace packages (shared, runtime, client-utils) resolve to the image own /app/packages copy.
        const ws = {};
        for (const d of fs.readdirSync("/app/packages")) {
          try { ws[JSON.parse(fs.readFileSync(path.join("/app/packages", d, "package.json"), "utf8")).name] = path.join("/app/packages", d); } catch {}
        }
        for (const dep of Object.keys(deps)) {
          const hoisted = path.join("/app/node_modules", dep);
          const src = fs.existsSync(hoisted) ? fs.realpathSync(hoisted) : ws[dep];
          if (!src) { console.error("[test-entrypoint] plugin lane: dependency not found in the image: " + dep); continue; }
          const dest = path.join(pkgDir, "node_modules", dep);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.rmSync(dest, { recursive: true, force: true });
          fs.symlinkSync(src, dest);
        }
        let s = {};
        try { s = JSON.parse(fs.readFileSync(settings, "utf8")); } catch {}
        if (!Array.isArray(s.packages)) s.packages = [];
        const entry = "npm:" + name;
        if (!s.packages.includes(entry)) s.packages.push(entry);
        // Route the dashboard package operations through the lane npm shim (docker/lane-npm.sh; F8).
        s.npmCommand = [laneNpm];
        fs.mkdirSync(path.dirname(settings), { recursive: true });
        fs.writeFileSync(settings, JSON.stringify(s, null, 2) + "\n");
      ' "${NPM_ROOT}/${name}" "${NPM_ROOT}" "${PI_DIR}/agent/settings.json" "${name}" "${LANE_STAGE}/bin/npm"
      echo "[test-entrypoint] plugin lane: installed ${name} (pi-package, untrusted)"
    done
  fi

  # --- Identity plane seed (PI_E2E_IDENTITY=1) ------------------------------
  # Activates the multi-user identity plane for the §11.2 E2E using a LIGHTWEIGHT
  # in-container fake OIDC issuer (packages/shared/.../fake-oidc-issuer.ts) — NOT
  # a real Keycloak. Boots the issuer, waits for discovery, then points the
  # bundled keycloak-resolver at it + adds it to the trust list. Once active,
  # every session read/write road is owner-gated (§8.1/§8.2), so the two-user
  # specs can assert a non-owner reaches none of Anna's sessions. The issuer is
  # http:// on loopback, so `allowInsecureHttp` is required to activate.
  #
  # Opt-in only: unset (the default) never boots the issuer nor trusts the
  # resolver, so the plane stays inert and every other spec sees the harness
  # exactly as before. See openspec change: add-multi-user-identity-plane §11.2.
  if [ "${PI_E2E_IDENTITY:-}" = "1" ]; then
    IDENTITY_PORT="${PI_E2E_IDENTITY_PORT:-18090}"
    IDENTITY_ISSUER="${PI_E2E_IDENTITY_ISSUER:-http://127.0.0.1:${IDENTITY_PORT}}"
    # PI_E2E_IDENTITY_LOGIN=1 → interactive issuer login form (users anna/bela).
    IDENTITY_USERS=""
    if [ "${PI_E2E_IDENTITY_LOGIN:-}" = "1" ]; then IDENTITY_USERS="anna:anna-pw,bela:bela-pw"; fi
    if [ -n "${PI_E2E_IDENTITY_KEYCLOAK:-}" ]; then
      # REAL Keycloak on the host (e.g. http://localhost:18080/realms/pi-identity).
      # Forward container localhost:<port> 
o> host.docker.internal:<port> over
      # raw TCP so the Host header, and therefore Keycloak's `iss`, is identical
      # for the host browser and the in-container resolver/login plugin.
      IDENTITY_ISSUER="${PI_E2E_IDENTITY_KEYCLOAK%/}"
      IDP_KIND="real Keycloak via host.docker.internal"
      KC_PORT="$(node -e 'console.log(new URL(process.argv[1]).port || 80)' "${IDENTITY_ISSUER}")"
      node -e '
        const net = require("node:net"); const port = Number(process.argv[1]);
        net.createServer((c) => { const u = net.connect(port, "host.docker.internal"); c.pipe(u).pipe(c);
          u.on("error", () => c.destroy()); c.on("error", () => u.destroy()); }).listen(port, "127.0.0.1");
      ' "${KC_PORT}" >/tmp/kc-forward.log 2>&1 &
    else
    IDP_KIND="fake issuer, log /tmp/fake-oidc.log"
    # Boot the fake issuer in the background (tsx, from baked source).
    PI_E2E_IDENTITY_USERS="${IDENTITY_USERS}" \
    PI_E2E_IDENTITY_PORT="${IDENTITY_PORT}" \
    PI_E2E_IDENTITY_ISSUER="${IDENTITY_ISSUER}" \
    PI_E2E_IDENTITY_AUDIENCE="${PI_E2E_IDENTITY_AUDIENCE:-pi-dashboard}" \
      /app/node_modules/.bin/tsx /app/scripts/fake-oidc-run.ts \
      >/tmp/fake-oidc.log 2>&1 &
    fi
    # Wait for discovery to answer before seeding (resolver activates lazily,
    # but a fast spec could race the boot otherwise).
    for _i in $(seq 1 30); do
      if curl -fsS "${IDENTITY_ISSUER}/.well-known/openid-configuration" >/dev/null 2>&1; then break; fi
      sleep 0.5
    done
    echo "[test-entrypoint] PI_E2E_IDENTITY: OIDC issuer up at ${IDENTITY_ISSUER} (${IDP_KIND})"
    node -e '
      const fs = require("node:fs");
      const [out, issuer, audience] = process.argv.slice(1);
      let cfg = {};
      try { cfg = JSON.parse(fs.readFileSync(out, "utf8")); } catch {}
      cfg.plugins = {
        ...(cfg.plugins ?? {}),
        "keycloak-resolver": { enabled: true, issuer, audience, allowInsecureHttp: true },
      };
      const trusted = new Set([
        ...(cfg.identity?.trustedResolverPlugins ?? []),
        "keycloak-resolver",
      ]);
      cfg.identity = { ...(cfg.identity ?? {}), trustedResolverPlugins: [...trusted] };
      fs.writeFileSync(out, JSON.stringify(cfg) + "\n");
    ' "${PI_DIR}/dashboard/config.json" "${IDENTITY_ISSUER}" "${PI_E2E_IDENTITY_AUDIENCE:-pi-dashboard}"
    echo "[test-entrypoint] PI_E2E_IDENTITY: seeded keycloak-resolver (issuer=${IDENTITY_ISSUER}) + trust → config.json"
    # Seed one Anna-owned + one Béla-owned ENDED session so the two-user spec can
    # assert the owner-split over the real server (list/bootstrap/detail gating)
    # without a slow live spawn. Owner `iss` MUST equal the resolver issuer.
    node /app/scripts/seed-identity-sessions.mjs "${PI_DIR}/agent/sessions" "${IDENTITY_ISSUER}"
    # Login plugin (D19/D21): without a trusted login descriptor identity stays
    # INERT, so the browser never shows "Sign in". Installs the spike login
    # plane from the mounted checkout and trusts it. tasks §18.10.
    if [ "${PI_E2E_IDENTITY_LOGIN:-}" = "1" ]; then
      LOGIN_SRC="${HOST_CWD:-}/spike/identity-login-plane"
      [ -f "${LOGIN_SRC}/package.json" ] || { echo "[test-entrypoint] FATAL: PI_E2E_IDENTITY_LOGIN=1 but ${LOGIN_SRC} missing" >&2; exit 1; }
      mkdir -p "${PI_DIR}/dashboard/plugins"
      cp -a "${LOGIN_SRC}" "${PI_DIR}/dashboard/plugins/identity-login-plane"
      rm -rf "${PI_DIR}/dashboard/plugins/identity-login-plane/test"
      node -e '
        const fs = require("node:fs");
        const out = process.argv[1];
        const cfg = JSON.parse(fs.readFileSync(out, "utf8"));
        const t = new Set([...(cfg.identity?.trustedResolverPlugins ?? []), "identity-login-plane"]);
        cfg.identity = { ...(cfg.identity ?? {}), trustedResolverPlugins: [...t] };
        fs.writeFileSync(out, JSON.stringify(cfg) + "\n");
      ' "${PI_DIR}/dashboard/config.json"
      export PI_LOGIN_ISSUER="${IDENTITY_ISSUER}" PI_LOGIN_BROWSER_ISSUER="${IDENTITY_ISSUER}" PI_LOGIN_CLIENT_ID="dashboard-web"
      echo "[test-entrypoint] PI_E2E_IDENTITY_LOGIN: installed + trusted identity-login-plane (issuer=${IDENTITY_ISSUER})"
    else
      # D21 arming: a resolver alone stays INERT (self-lockout guard). The
      # bearer-driven specs (no browser login) still need an ENFORCED plane, so
      # install a trusted fixture login-descriptor drop-in. `fixture:true` is
      # loaded because the harness sets PI_DASHBOARD_FIXTURE_PLUGINS=1. tasks §18.10.
      FIX_DIR="${PI_DIR}/dashboard/plugins/identity-fixture-login"
      mkdir -p "${FIX_DIR}"
      cat > "${FIX_DIR}/package.json" <<'FIXPKG'
{"name":"@test/identity-fixture-login","version":"0.0.0","private":true,"type":"module","pi-dashboard-plugin":{"id":"identity-fixture-login","fixture":true,"displayName":"Identity fixture login (test)","claims":[],"priority":100,"server":"./server.mjs"}}
FIXPKG
      cat > "${FIX_DIR}/server.mjs" <<'FIXSRV'
export default async function register(ctx) {
  ctx.registerBrowserLoginConfig({ loginUrl: "/identity-fixture-login/login", logoutUrl: "/identity-fixture-login/logout" });
}
FIXSRV
      node -e '
        const fs = require("node:fs");
        const out = process.argv[1];
        const cfg = JSON.parse(fs.readFileSync(out, "utf8"));
        const t = new Set([...(cfg.identity?.trustedResolverPlugins ?? []), "identity-fixture-login"]);
        cfg.identity = { ...(cfg.identity ?? {}), trustedResolverPlugins: [...t] };
        fs.writeFileSync(out, JSON.stringify(cfg) + "\n");
      ' "${PI_DIR}/dashboard/config.json"
      echo "[test-entrypoint] PI_E2E_IDENTITY: installed + trusted identity-fixture-login descriptor (arms enforcement, D21)"
    fi
  fi

  # --- Faux model: stage the fixture as a global auto-discovered extension ---
  # pi auto-discovers ~/.pi/agent/extensions/*/index.ts (no -e, no trust gate).
  # Subdir form is required because the extension imports ./faux-scenarios.js.
  # The Dockerfile COPYs qa/fixtures to /app/qa/fixtures. No-op when present.
  FAUX_SRC="/app/qa/fixtures"
  FAUX_EXT_DIR="${PI_DIR}/agent/extensions/faux-provider"
  if [ -f "${FAUX_SRC}/faux-provider.ext.ts" ] && [ ! -f "${FAUX_EXT_DIR}/index.ts" ]; then
    mkdir -p "${FAUX_EXT_DIR}"
    cp "${FAUX_SRC}/faux-provider.ext.ts" "${FAUX_EXT_DIR}/index.ts"
    cp "${FAUX_SRC}/faux-scenarios.ts" "${FAUX_EXT_DIR}/faux-scenarios.ts"
    # The fixture imports `@earendil-works/pi-ai`, unresolvable from
    # ~/.pi/agent/extensions/. Symlink /app/node_modules (where the repo dep
    # lives) into the extension dir so node/jiti resolves pi-ai from here.
    ln -sfn /app/node_modules "${FAUX_EXT_DIR}/node_modules"
    echo "[test-entrypoint] PI_E2E_SEED: staged faux extension → ${FAUX_EXT_DIR}"
  fi

  # --- ctx.ui.notify driver: the only L3 lever on the notify path ---
  # The faux model can emit tool calls but cannot call `ctx.ui.notify`, so the
  # `notify-probe` scenario calls this fixture's `e2e_notify` tool instead.
  # See change: split-notify-from-prompt-request.
  NOTIFY_EXT_DIR="${PI_DIR}/agent/extensions/e2e-notify"
  if [ -f "${FAUX_SRC}/e2e-notify.ext.ts" ] && [ ! -f "${NOTIFY_EXT_DIR}/index.ts" ]; then
    mkdir -p "${NOTIFY_EXT_DIR}"
    cp "${FAUX_SRC}/e2e-notify.ext.ts" "${NOTIFY_EXT_DIR}/index.ts"
    ln -sfn /app/node_modules "${NOTIFY_EXT_DIR}/node_modules"
    echo "[test-entrypoint] PI_E2E_SEED: staged notify driver → ${NOTIFY_EXT_DIR}"
  fi

  # --- Custom-entry driver (change: render-inline-reasoning-and-custom-entries):
  # the faux model can only emit tool calls, so `pi.sendMessage` /
  # `pi.appendEntry` need a fixture tool — the `custom-entries` scenario calls
  # `e2e_custom_message` / `e2e_custom_entry` to drive the REAL bridge forward
  # + replay paths.
  CUSTOM_EXT_DIR="${PI_DIR}/agent/extensions/e2e-custom"
  if [ -f "${FAUX_SRC}/e2e-custom.ext.ts" ]; then
    # Copy index.ts only when absent; repair the node_modules link whenever
    # absent — a prior partial seed (index.ts without the link) must still
    # resolve its imports (CodeRabbit: idempotent seeding).
    if [ ! -f "${CUSTOM_EXT_DIR}/index.ts" ]; then
      mkdir -p "${CUSTOM_EXT_DIR}"
      cp "${FAUX_SRC}/e2e-custom.ext.ts" "${CUSTOM_EXT_DIR}/index.ts"
      echo "[test-entrypoint] PI_E2E_SEED: staged custom-entry driver → ${CUSTOM_EXT_DIR}"
    fi
    [ -e "${CUSTOM_EXT_DIR}/node_modules" ] || ln -sfn /app/node_modules "${CUSTOM_EXT_DIR}/node_modules"
  fi

  # --- Untrusted-content guard + its `stub_fetch` source (change:
  # add-untrusted-content-guard, test-plan #F1). The guard is inert for every
  # other spec: it only rewrites results of untrusted tools and only gates
  # sensitive tools after one ran, and no other faux scenario calls one. The
  # guard is staged as a re-export of the workspace source so /app/node_modules
  # (htmlparser2) resolves from the package's own location.
  GUARD_EXT_DIR="${PI_DIR}/agent/extensions/untrusted-content-guard"
  if [ -f /app/packages/untrusted-content-guard/src/extension.ts ] && [ ! -f "${GUARD_EXT_DIR}/index.ts" ]; then
    mkdir -p "${GUARD_EXT_DIR}"
    printf '%s\n' 'export { default } from "/app/packages/untrusted-content-guard/src/extension.ts";' > "${GUARD_EXT_DIR}/index.ts"
    echo "[test-entrypoint] PI_E2E_SEED: staged untrusted-content guard → ${GUARD_EXT_DIR}"
  fi
  STUB_FETCH_EXT_DIR="${PI_DIR}/agent/extensions/e2e-stub-fetch"
  if [ -f "${FAUX_SRC}/e2e-stub-fetch.ext.ts" ]; then
    if [ ! -f "${STUB_FETCH_EXT_DIR}/index.ts" ]; then
      mkdir -p "${STUB_FETCH_EXT_DIR}"
      cp "${FAUX_SRC}/e2e-stub-fetch.ext.ts" "${STUB_FETCH_EXT_DIR}/index.ts"
      echo "[test-entrypoint] PI_E2E_SEED: staged stub_fetch fixture → ${STUB_FETCH_EXT_DIR}"
    fi
    [ -e "${STUB_FETCH_EXT_DIR}/node_modules" ] || ln -sfn /app/node_modules "${STUB_FETCH_EXT_DIR}/node_modules"
  fi

  # --- Oversize-frame driver (change: bound-bridge-event-payloads, test-plan #F3):
  # `spike_bloat` returns a 40 MiB text result so `turn_end` carries a huge
  # boundary payload; the `spike-bloat` faux scenario calls it.
  BLOAT_EXT_DIR="${PI_DIR}/agent/extensions/spike-bloat"
  if [ -f "${FAUX_SRC}/spike-bloat.ext.ts" ]; then
    if [ ! -f "${BLOAT_EXT_DIR}/index.ts" ]; then
      mkdir -p "${BLOAT_EXT_DIR}"
      cp "${FAUX_SRC}/spike-bloat.ext.ts" "${BLOAT_EXT_DIR}/index.ts"
      echo "[test-entrypoint] PI_E2E_SEED: staged spike_bloat fixture → ${BLOAT_EXT_DIR}"
    fi
    [ -e "${BLOAT_EXT_DIR}/node_modules" ] || ln -sfn /app/node_modules "${BLOAT_EXT_DIR}/node_modules"
  fi

  # --- Fake subagents extension (change: add-agent-teams-in-process, task 2.7, decision B105) ---
  # Implements the RECORDED `agent-teams-subagents-contract` (capabilities, spawn, steer, stop, scripted children
  # emitting created/started/completed|failed+idle/disposed) so the in-process teams rows run before the upstream release
  # exists. Same `subagents:*` bus channels as the real package, so the two NEVER coexist (claim rule: the first
  # activation answers): staged ONLY under PI_FAKE_SUBAGENTS=1, and `register_subagents` is SKIPPED below. Staged as a
  # re-export of the checked-in source so its relative imports (the plugin's recorded contract double) resolve from
  # /app/qa/fixtures. Unset = harness unchanged. Child scripts: FAKE_SUBAGENTS_* env / `[[fake-run:..]]` prompt sentinels
  # (see the fixture header).
  FAKE_SA_EXT_DIR="${PI_DIR}/agent/extensions/fake-subagents"
  if [ "${PI_FAKE_SUBAGENTS:-}" = "1" ] && [ -f "${FAUX_SRC}/fake-subagents.ext.ts" ] && [ ! -f "${FAKE_SA_EXT_DIR}/index.ts" ]; then
    mkdir -p "${FAKE_SA_EXT_DIR}"
    printf '%s\n' 'export { default } from "/app/qa/fixtures/fake-subagents.ext.ts";' > "${FAKE_SA_EXT_DIR}/index.ts"
    ln -sfn /app/node_modules "${FAKE_SA_EXT_DIR}/node_modules"
    echo "[test-entrypoint] PI_FAKE_SUBAGENTS: staged fake subagents extension → ${FAKE_SA_EXT_DIR}"
  fi

  # Also seed pi's own settings.json defaultProvider+defaultModel (read at pi
  # startup) so the faux model is selected even before the bridge gate runs.
  # The merge decision-table + file wrapper live in the standalone module so the
  # L1 suite can unit-test them; it owns the seed log and no-ops when already
  # set. See change: split-faux-seed-default-provider.
  SETTINGS="${PI_DIR}/agent/settings.json"
  node /app/scripts/seed-settings-default-model.mjs "${SETTINGS}"
  # E2E-only compaction tuning for the replay-compaction-boundary browser
  # specs: lower `keepRecentTokens` so a manual /compact leaves something to
  # summarize after a few small turns. Same standalone-module pattern as above.
  # See change: replay-compaction-boundary.
  node /app/scripts/seed-settings-compaction.mjs "${SETTINGS}"
  # E2E-only seed: >120 ended sessions across dummy directories plus one stub dir
  # outside the snapshot window for fix-connect-snapshot-frame-loss (task 8.1).
  node /app/scripts/seed-sessions-window.mjs "${PI_DIR}/agent/sessions"

  # --- Faux role-preset: every role -> faux/faux-1 (change: add-flow-plugin-e2e-tests) ---
  # Delivery decision (design Open Question resolved): IMAGE-BAKED via this seed
  # step, matching auth.json/config.json/settings.json above. Lets flow agents
  # using `model: @role` resolve to the key-free faux model AND exercises the
  # model:resolve path (a field-bug class). Strips the fixture's `_comment` doc
  # key so pi never sees an unknown field. No-op when providers.json exists.
  ROLES_SRC="/app/qa/fixtures/faux-roles.json"
  PROVIDERS="${PI_DIR}/agent/providers.json"
  if [ -f "${ROLES_SRC}" ] && [ ! -f "${PROVIDERS}" ]; then
    node -e '
      const fs = require("node:fs");
      const c = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      delete c._comment;
      fs.writeFileSync(process.argv[2], JSON.stringify(c, null, 2) + "\n");
    ' "${ROLES_SRC}" "${PROVIDERS}"
    echo "[test-entrypoint] PI_E2E_SEED: seeded faux role-preset → providers.json"
  fi

  # --- Decoration-mismatched local install (change: match-local-installs-by-package-name) ---
  # A local checkout whose DIRECTORY basename is decorated differently from its
  # published npm name: dir `image-fit-extension` vs name
  # `@blackbelt-technology/pi-image-fit-extension`. The pure-string sourcesMatch
  # basename rule cannot match these, so the recommended-extensions enrichment
  # must fall back to reading package.json#name to report the entry Active.
  # Registered in settings.json packages[] => it lands in activeSources, which is
  # the site that drives the card's Active/Remove button.
  # Manifest creation and settings registration are INDEPENDENT: /fixtures is
  # repopulated from the image each run while ~/.pi lives on a separate tmpfs,
  # so the two can legitimately disagree. Gating registration on "package.json
  # absent" would skip it whenever the dir survives but settings.json does not,
  # leaving the E2E spec without its active source. Both halves are idempotent.
  # The stub MUST be loadable. Registering it in `packages[]` makes pi load it as
  # an extension, and an entry-less manifest is FATAL at startup under pi 0.83:
  #   Failed to load extension "/fixtures/local-pkg/image-fit-extension":
  #     Cannot find module '/fixtures/local-pkg/image-fit-extension'
  # That killed every spawned session, so every spawn-based E2E spec failed far
  # from its real assertion. A no-op `pi.extensions` entry keeps the fixture's
  # ACTUAL point intact (dir basename decorated differently from package.json
  # #name, so the pure-string sourcesMatch rule cannot match) while letting pi
  # start. See change: restore-ask-user-tool-state-on-reconnect.
  LOCAL_PKG_DIR="/fixtures/local-pkg/image-fit-extension"
  if [ ! -f "${LOCAL_PKG_DIR}/package.json" ]; then
    mkdir -p "${LOCAL_PKG_DIR}"
    printf '%s\n' '{ "name": "@blackbelt-technology/pi-image-fit-extension", "version": "0.0.1", "type": "module", "pi": { "extensions": ["index.js"] } }' \
      > "${LOCAL_PKG_DIR}/package.json"
  fi
  # Entry is deliberately inert: this fixture exists to be NAME-MATCHED on the
  # extensions card, never to do work.
  if [ ! -f "${LOCAL_PKG_DIR}/index.js" ]; then
    printf '%s\n' 'export default function localImageFitStub() {}' \
      > "${LOCAL_PKG_DIR}/index.js"
  fi
  # Always ensure settings.json packages[] carries the path (no-op when present).
  node -e '
    const fs = require("node:fs");
    const path = require("node:path");
    const [p, dir] = process.argv.slice(1);
    let s = {};
    try { s = JSON.parse(fs.readFileSync(p, "utf8")); } catch {}
    if (!Array.isArray(s.packages)) s.packages = [];
    if (!s.packages.includes(dir)) s.packages.push(dir);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify(s, null, 2) + "\n");
  ' "${PI_DIR}/agent/settings.json" "${LOCAL_PKG_DIR}"
  echo "[test-entrypoint] PI_E2E_SEED: decorated local install registered → ${LOCAL_PKG_DIR}"

  # --- Fake pi package for the runtime picker's "Add a pi" scenario ---------
  # A complete-looking pi package (manifest + both entry files) at a path no
  # enumerated location probes, so adding it lands in the user registry.
  # tests/e2e/pi-runtime-picker.spec.ts #F4 resets the selection afterwards.
  # See change: pi-runtime-install-registry.
  PI_RUNTIME_FIXTURE="/tmp/pi-e2e-fixture/pi"
  mkdir -p "${PI_RUNTIME_FIXTURE}/dist"
  printf '{"name":"@earendil-works/pi-coding-agent","version":"9.9.9"}\n' > "${PI_RUNTIME_FIXTURE}/package.json"
  printf '#!/usr/bin/env node\n' > "${PI_RUNTIME_FIXTURE}/dist/cli.js"
  printf 'export {};\n' > "${PI_RUNTIME_FIXTURE}/dist/index.js"
  echo "[test-entrypoint] PI_E2E_SEED: fake pi package for the runtime picker → ${PI_RUNTIME_FIXTURE}"

  # --- Plugin-page fixture states (change: plugin-settings-pages) ---
  # Two user-installed plugins in ~/.pi/dashboard/plugins/ whose STATUS is the
  # point, not their behaviour. The plugin settings page must render host chrome
  # + the right banner for each, and the nav rail must keep both (membership
  # keys on `enabled`, not `loaded` — design D4).
  #   e2e-broken     server entry throws on load     -> status.error
  #   e2e-needs-req  requires an absent pi extension -> missingRequirements
  # Both claim `settings-section` so they earn a page and a nav child.
  # Idempotent: each is written only when its manifest is absent.
  PLUGINS_DIR="${PI_DIR}/dashboard/plugins"

  BROKEN_DIR="${PLUGINS_DIR}/e2e-broken"
  mkdir -p "${BROKEN_DIR}"
  if [ ! -f "${BROKEN_DIR}/package.json" ]; then
    printf '%s\n' '{ "name": "e2e-broken-plugin", "version": "0.0.1", "type": "module" }' \
      > "${BROKEN_DIR}/package.json"
  fi
  if [ ! -f "${BROKEN_DIR}/dashboard-plugin.json" ]; then
    cat > "${BROKEN_DIR}/dashboard-plugin.json" <<'JSON'
{
  "id": "e2e-broken",
  "displayName": "E2E Broken",
  "server": "./server.js",
  "claims": [{ "slot": "settings-section", "component": "Settings" }]
}
JSON
  fi
  if [ ! -f "${BROKEN_DIR}/server.js" ]; then
    printf '%s\n' 'throw new Error("Bridge path conflict: e2e-broken cannot load");' \
      > "${BROKEN_DIR}/server.js"
  fi
  echo "[test-entrypoint] PI_E2E_SEED: errored plugin fixture ready → ${BROKEN_DIR}"

  NEEDS_REQ_DIR="${PLUGINS_DIR}/e2e-needs-req"
  mkdir -p "${NEEDS_REQ_DIR}"
  if [ ! -f "${NEEDS_REQ_DIR}/package.json" ]; then
    printf '%s\n' '{ "name": "e2e-needs-req-plugin", "version": "0.0.1", "type": "module" }' \
      > "${NEEDS_REQ_DIR}/package.json"
  fi
  if [ ! -f "${NEEDS_REQ_DIR}/dashboard-plugin.json" ]; then
    cat > "${NEEDS_REQ_DIR}/dashboard-plugin.json" <<'JSON'
{
  "id": "e2e-needs-req",
  "displayName": "E2E Needs Requirement",
  "requires": { "piExtensions": ["pi-e2e-absent-extension"] },
  "claims": [{ "slot": "settings-section", "component": "Settings" }]
}
JSON
  fi
  echo "[test-entrypoint] PI_E2E_SEED: unmet-requirement plugin fixture ready → ${NEEDS_REQ_DIR}"

  # A plugin that DEPENDS on another, so disabling the dependency cascades and
  # the toggle raises the cascade-confirm dialog. No monorepo plugin declares
  # dependsOn, so without this fixture the cascade path is unreachable at L3.
  DEPENDENT_DIR="${PLUGINS_DIR}/e2e-dependent"
  mkdir -p "${DEPENDENT_DIR}"
  if [ ! -f "${DEPENDENT_DIR}/package.json" ]; then
    printf '%s\n' '{ "name": "e2e-dependent-plugin", "version": "0.0.1", "type": "module" }' \
      > "${DEPENDENT_DIR}/package.json"
  fi
  if [ ! -f "${DEPENDENT_DIR}/dashboard-plugin.json" ]; then
    cat > "${DEPENDENT_DIR}/dashboard-plugin.json" <<'JSON'
{
  "id": "e2e-dependent",
  "displayName": "E2E Dependent",
  "dependsOn": ["e2e-needs-req"],
  "claims": [{ "slot": "settings-section", "component": "Settings" }]
}
JSON
  fi
  echo "[test-entrypoint] PI_E2E_SEED: dependency-cascade plugin fixture ready → ${DEPENDENT_DIR}"

  # --- Flow-plugin e2e peers, selected by PI_TEST_PEERS (change: add-flow-plugin-e2e-tests) ---
  # Variant: both (the name is kept for existing callers). UNSET => skipped
  # entirely (non-flow specs run exactly as before). The pi-flows engine is baked
  # globally by the Dockerfile; here it is wired so the L3 harness can drive real
  # flows: settings.json packages[] (pi loads it => flow discovery + run) AND a
  # bare `pi-flows` node_modules symlink. The no-am / legacy / bad-registration
  # variants and the Claude peer package were removed by change:
  # retire-anthropic-messages-bridge.
  if [ -n "${PI_TEST_PEERS:-}" ]; then
    PF_GLOBAL="/usr/local/lib/node_modules/@blackbelt-technology/pi-flows"
    SA_GLOBAL="/usr/local/lib/node_modules/@blackbelt-technology/pi-dashboard-subagents"
    SESSION_CWD="/fixtures/sample-git"
    NM="${SESSION_CWD}/node_modules"
    SETTINGS="${PI_DIR}/agent/settings.json"
    mkdir -p "${NM}/@blackbelt-technology"

    # Pre-trust the session cwd. The .pi/flows resources (project settings +
    # flows/agents) make /fixtures/sample-git "trust-requiring": a headless RPC
    # session would BLOCK on pi's interactive "Trust project folder?" prompt and
    # never register -> REGISTER_TIMEOUT, no card. Seed pi's trust store
    # (~/.pi/agent/trust.json, cwd -> true; walks parents) so every spawned
    # session auto-trusts. See change: add-flow-plugin-e2e-tests.
    node -e '
      const fs = require("node:fs");
      const [p, cwd] = process.argv.slice(1);
      let d = {};
      try { d = JSON.parse(fs.readFileSync(p, "utf8")); } catch {}
      d[cwd] = true;
      fs.writeFileSync(p, JSON.stringify(d, null, 2) + "\n");
    ' "${PI_DIR}/agent/trust.json" "${SESSION_CWD}" \
      && echo "[test-entrypoint] PI_TEST_PEERS: pre-trusted ${SESSION_CWD} (trust.json)"

    register_flows() {
      ln -sfn "${PF_GLOBAL}" "${NM}/pi-flows"
      # Tool-name precedence is FIRST-registration-wins across packages[]
      # (pi `ExtensionRunner.getAllRegisteredTools`). pi-flows registers its own
      # `ask_user` ({question,type}) at LOAD time, so if it precedes the
      # dashboard bridge every faux `ask_user` scenario fails schema validation
      # and no interactive widget ever mounts. Pin the bridge FIRST so the
      # dashboard's `ask_user` ({method,title}) is the one the agent calls.
      # See change: split-notify-from-prompt-request.
      node -e '
        const fs = require("node:fs");
        const path = require("node:path");
        const [p, dir, bridge] = process.argv.slice(1);
        let s = {};
        try { s = JSON.parse(fs.readFileSync(p, "utf8")); } catch {}
        if (!Array.isArray(s.packages)) s.packages = [];
        if (!s.packages.includes(dir)) s.packages.push(dir);
        s.packages = [bridge, ...s.packages.filter((e) => e !== bridge)];
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, JSON.stringify(s, null, 2) + "\n");
      ' "${SETTINGS}" "${PF_GLOBAL}" "/app/packages/extension"
    }

    # The `tool_execution_update` producer. Registered unconditionally (not under
    # a PI_TEST_PEERS arm) because the collapse scenarios need it in every peer
    # shape, and it registers no `ask_user`, so it cannot disturb the
    # first-registration-wins tool precedence `register_flows` guards.
    # See change: collapse-superseded-tool-execution-updates.
    register_subagents() {
      ln -sfn "${SA_GLOBAL}" "${NM}/@blackbelt-technology/pi-dashboard-subagents"
      node -e '
        const fs = require("node:fs");
        const path = require("node:path");
        const [p, dir, bridge] = process.argv.slice(1);
        let s = {};
        try { s = JSON.parse(fs.readFileSync(p, "utf8")); } catch {}
        if (!Array.isArray(s.packages)) s.packages = [];
        if (!s.packages.includes(dir)) s.packages.push(dir);
        s.packages = [bridge, ...s.packages.filter((e) => e !== bridge)];
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, JSON.stringify(s, null, 2) + "\n");
      ' "${SETTINGS}" "${SA_GLOBAL}" "/app/packages/extension" \
        && echo "[test-entrypoint] registered pi-dashboard-subagents (tool_execution_update producer)"
    }
    if [ "${PI_FAKE_SUBAGENTS:-}" = "1" ]; then
      # Same `subagents:*` channels: the fake answers them, the real package must not (change: add-agent-teams-in-process).
      echo "[test-entrypoint] PI_FAKE_SUBAGENTS=1: skipping subagents producer (the fake subagents extension owns the subagents:* channels)"
    else
      register_subagents
    fi

    case "${PI_TEST_PEERS}" in
      both)
        register_flows
        ;;
      *)
        echo "[test-entrypoint] WARN: unknown PI_TEST_PEERS='${PI_TEST_PEERS}' (both)" >&2
        ;;
    esac

    # Loading the pi-flows engine (jiti TS-compile of the whole engine) on a COLD
    # RPC spawn can exceed the 30s spawnRegisterTimeoutMs default under container
    # load -> the dashboard-spawned session hits REGISTER_TIMEOUT and no card
    # appears. Two mitigations (harness-only):
    #  1) bump spawnRegisterTimeoutMs in the seeded config.json (clamped 120000),
    #  2) warm the jiti compile cache once here so the FIRST UI-spawned session
    #     reuses cached JS instead of paying the full compile in the register
    #     window. Both gated on PI_TEST_PEERS so non-flow runs are unaffected.
    CFG="${PI_DIR}/dashboard/config.json"
    node -e '
      const fs = require("node:fs");
      const p = process.argv[1];
      let c = {};
      try { c = JSON.parse(fs.readFileSync(p, "utf8")); } catch {}
      c.spawnRegisterTimeoutMs = 90000;
      fs.writeFileSync(p, JSON.stringify(c) + "\n");
    ' "${CFG}" && echo "[test-entrypoint] PI_TEST_PEERS: bumped spawnRegisterTimeoutMs=90000"
    # Warm the jiti compile cache in the BACKGROUND so it never delays container
    # readiness (the health gate below must not wait ~40s for the compile). By
    # the time a spec spawns its first session the cache is warm (or warming);
    # the bumped spawnRegisterTimeoutMs covers any residual cold compile.
    echo "[test-entrypoint] PI_TEST_PEERS: warming pi-flows jiti compile cache (background)..."
    ( cd "${SESSION_CWD}" && timeout 120 pi --list-models >/dev/null 2>&1 || true ) &
    echo "[test-entrypoint] PI_TEST_PEERS=${PI_TEST_PEERS}: wired flow-plugin e2e peers"
  fi
fi

# --- 2. Launch the dashboard daemon via the base entrypoint ----------------
# The base entrypoint seeds auth/config, starts tmux, then runs
# `pi-dashboard start` — which spawns a DETACHED server daemon (pidfile below)
# and returns once it polls healthy. We keep PID 1 alive afterward (step 4).
PORT="${DASHBOARD_PORT:-18000}"
PIDFILE="${HOME:-/home/pi}/.pi/dashboard/server.pid"
echo "[test-entrypoint] launching dashboard daemon via base entrypoint..."
# The base launcher waits up to 30s for readiness then exits non-zero, but the
# server is spawned DETACHED (unref'd) and SURVIVES that timeout — cold-start
# on a loaded host can exceed 30s. Tolerate a non-zero
# return; our own health poll below is the authority on readiness.
# NO_SUPERVISE: the base entrypoint now supervises the daemon itself, which
# would block before this script's smoke checks ever ran. We do our own
# supervising in step 4, with the same shared helper.
PI_ENTRYPOINT_NO_SUPERVISE=1 /usr/local/bin/entrypoint.sh "$@" \
  || echo "[test-entrypoint] base launcher exited non-zero (likely readiness timeout); daemon is detached, polling health..."

# --- 3. Fail-fast smoke check ----------------------------------------------
smoke_fail() {
  echo "[test-entrypoint] SMOKE FAILED: $1" >&2
  [ -f "${PIDFILE}" ] && kill -TERM "$(cat "${PIDFILE}")" 2>/dev/null || true
  exit 1
}

# Confirm HTTP /api/health. Poll generously — a slow cold start may still
# be initializing after the base launcher's 30s window elapsed.
healthy=0
for _ in $(seq 1 90); do
  if curl --connect-timeout 1 --max-time 2 -fsS "http://localhost:${PORT}/api/health" >/dev/null 2>&1; then
    healthy=1
    break
  fi
  sleep 1
done
[ "${healthy}" = "1" ] || smoke_fail "GET /api/health did not return 200 within ~90s"
echo "[test-entrypoint] health OK"

# One WebSocket connect to /ws (Node 22 ships a global WebSocket client).
# When the identity plane is ACTIVE (PI_E2E_IDENTITY=1) a ticketless browser
# `/ws` upgrade is REFUSED by design (§9.2, armed per D21) — so this smoke connect would fail
# and crash-loop PID 1. Skip it; the identity specs assert the ticketed path.
if [ "${PI_E2E_IDENTITY:-}" = "1" ]; then
  echo "[test-entrypoint] websocket smoke SKIPPED (PI_E2E_IDENTITY=1: enforced plane — a trusted login descriptor is always seeded (D21) — refuses ticketless /ws)"
else
  # Under the strict `requireLocalProof` default a bare loopback `/ws` upgrade is refused, so mint a
  # single-use ticket THROUGH the CLI (which proves local possession) and present it. See change:
  # close-container-loopback-impersonation (D5).
  WS_TICKET="$(pi-dashboard api POST /api/ws-ticket --port "${PORT}" --data '{"scope":"browser"}' 2>/dev/null | jq -r '.data.ticket // empty' 2>/dev/null || true)"
  [ -n "${WS_TICKET}" ] || smoke_fail "could not mint a WebSocket ticket (pi-dashboard api POST /api/ws-ticket)"
  node -e '
    const url = process.argv[1];
    const ws = new WebSocket(url);
    const t = setTimeout(() => { console.error("ws connect timeout"); process.exit(1); }, 5000);
    ws.onopen = () => { clearTimeout(t); ws.close(); process.exit(0); };
    ws.onerror = (e) => { clearTimeout(t); console.error("ws error", (e && e.message) || e); process.exit(1); };
  ' "ws://127.0.0.1:${PORT}/ws?ticket=${WS_TICKET}" || smoke_fail "WebSocket connect to /ws failed"
  echo "[test-entrypoint] websocket OK"
fi

echo "[test-entrypoint] SMOKE PASSED → dashboard ready on http://localhost:${PORT}"

# --- 3b. Independent (NOT dashboard-spawned) pi session --------------------
# Every session the dashboard spawns is SIGTERMed by `shutdownHeadlessProcesses()`
# on shutdown — "GONE and can never reattach" (server.ts). So a dashboard-spawned
# session can never demonstrate reconnect-after-restart: there is nothing left to
# re-register. This launches a pi that the dashboard did NOT spawn, exactly like a
# TUI session a user started themselves. It is absent from `headlessPidRegistry`,
# so a server restart leaves it running and its bridge reconnects — the real-world
# path `restore-ask-user-tool-state-on-reconnect` repairs.
#
# `--mode rpc` speaks JSON-RPC over stdio; with stdin closed it reads EOF and
# exits immediately, so `tail -f /dev/null` holds the pipe open. `setsid` detaches
# it from PID 1's process group so a restart cannot cascade into it.
# PI_DIR is only assigned inside the PI_E2E_SEED block above, but this line is
# evaluated unconditionally — so under `set -u` a plain (unseeded) test-up.sh
# died here immediately after its own smoke reported "dashboard ready",
# exiting 1 and failing every e2e health check. Default it the same way the
# seed block does.
INDEPENDENT_LOG="${PI_DIR:-${HOME:-/home/pi}/.pi}/dashboard/independent-session.log"
# DEFAULT OFF. Enabled explicitly by tests/e2e/global-setup.ts (and by hand for
# manual QA) because it adds a session card every spec would otherwise see.
# The session registers as `source:"tui"`, survives `/api/restart`, and
# re-registers over the bridge — which requires the `--pi-port` propagation fix
# in packages/server/src/spawn-process/restart-helper.ts, without which the
# restarted gateway falls back to 9999 and no live bridge can reconnect.
# Consumed by the reconnect scenario in tests/e2e/faux-ask.spec.ts (#F6).
if [ "${PI_E2E_INDEPENDENT_SESSION:-0}" = "1" ] && [ "${PI_E2E_SEED:-}" = "1" ]; then
  # DEDICATED cwd, never the shared /fixtures/sample-git. A session's cwd forms
  # a sidebar folder group, so parking this one in the fixture every other spec
  # asserts on perturbs them (directory-home.spec.ts fails outright). Its own
  # directory keeps the extra card in its own group; #F6 resolves the session by
  # `source:"tui"`, so the cwd is irrelevant to it.
  INDEPENDENT_CWD="${INDEPENDENT_SESSION_CWD:-/fixtures/independent-session}"
  mkdir -p "${INDEPENDENT_CWD}"
  if [ -d "${INDEPENDENT_CWD}" ]; then
    # Point the bridge at the RUNNING gateway. `config.json` carries no `piPort`,
    # so the bridge would default to 9999, find nothing, and try to AUTOSTART a
    # second dashboard — which fails with "readiness timeout" and leaves the
    # session connected to nothing.
    INDEPENDENT_URL="ws://localhost:${PI_GATEWAY_PORT:-18999}"
    setsid env PI_DASHBOARD_URL="${INDEPENDENT_URL}" \
      sh -c "cd '${INDEPENDENT_CWD}' && tail -f /dev/null | pi --mode rpc" \
      >> "${INDEPENDENT_LOG}" 2>&1 &
    echo "[test-entrypoint] PI_E2E_SEED: independent pi session launched in ${INDEPENDENT_CWD} → ${INDEPENDENT_URL} (log: ${INDEPENDENT_LOG})"
  else
    echo "[test-entrypoint] WARN: independent-session cwd ${INDEPENDENT_CWD} missing; skipped"
  fi
fi

# Single-dashboard invariant (fix-bridge-autostart-port-resolution, test-plan
# #X6) — deliberately run AFTER the boot-session step: autoStartServer fires
# when a SESSION connects, never at daemon boot, so a pre-3b check would pass
# tautologically. With PI_E2E_INDEPENDENT_SESSION=1 a session has connected
# above and its bridge has run the full auto-start chain; without it this
# still guards the daemon itself having come up on the production default
# port. The original mid-run split-brain (a spec-spawned session launching a
# competitor on :8000) is exercised by the specs; this smoke catches the
# boot-time shapes.
if [ "${PORT}" != "8000" ]; then
  # No -f: ANY HTTP response (even 4xx/5xx) proves a listener; -f would read
  # an erroring squatter as "port free".
  if curl --connect-timeout 1 --max-time 2 -sS "http://localhost:8000/api/health" >/dev/null 2>&1; then
    smoke_fail "a second dashboard answers on default port 8000 (split-brain: auto-start launched a competitor)"
  fi
  echo "[test-entrypoint] single-dashboard invariant OK (nothing on :8000)"
fi

# --- 4. Keep PID 1 alive for the daemon's lifetime -------------------------
# Same helper the base entrypoint uses, so the harness and the deployment
# cannot drift apart again — this loop existing ONLY here is what let the
# deployment ship without supervision while every E2E run stayed green.
# shellcheck source=docker/supervise-daemon.sh
. /usr/local/bin/supervise-daemon.sh
supervise_daemon "${PIDFILE}" "dashboard daemon" || smoke_fail "server.pid not found at ${PIDFILE}"
