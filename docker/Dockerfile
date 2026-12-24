# syntax=docker/dockerfile:1
# ---------------------------------------------------------------------------
# pi-dashboard all-in-one image.
#
# Stage `base`  — Debian Bookworm + Node 26 LTS, system tools, zrok, optional CodeGraph.
# Stage `app`   — non-root `pi` user, global pi agent, built dashboard, cleanup.
#
# Debian (glibc), NOT Alpine (musl): node-pty needs glibc for correct PTY
# behavior. See openspec change docker-packaging, Decision 2.
# ---------------------------------------------------------------------------

# ============================ base stage ===================================
FROM node:26-bookworm-slim AS base

# Pinned tool versions — override at build time with --build-arg.
ARG ZROK_VERSION=2.0.4
ARG GH_VERSION=2.62.0
ARG JJ_VERSION=0.24.0

ENV DEBIAN_FRONTEND=noninteractive

# 1.1 System packages. build-essential + python3 needed only for node-pty
# native compile in the app stage; removed there afterwards.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      tmux \
      jq \
      git \
      curl \
      ca-certificates \
      ripgrep \
      fd-find \
      poppler-utils \
      build-essential \
      python3 \
 && rm -rf /var/lib/apt/lists/*

# fd-find ships the binary as `fdfind` on Debian; expose `fd` too.
RUN ln -s "$(command -v fdfind)" /usr/local/bin/fd || true

# 1.2 zrok (pinned). Map Debian arch → zrok release arch.
RUN set -eux; \
    deb_arch="$(dpkg --print-architecture)"; \
    case "${deb_arch}" in \
      amd64) zrok_arch="amd64" ;; \
      arm64) zrok_arch="arm64" ;; \
      armhf) zrok_arch="armv7" ;; \
      *) echo "unsupported arch: ${deb_arch}" >&2; exit 1 ;; \
    esac; \
    asset="zrok_${ZROK_VERSION}_linux_${zrok_arch}.tar.gz"; \
    base="https://github.com/openziti/zrok/releases/download/v${ZROK_VERSION}"; \
    curl -fsSL -o "/tmp/${asset}" "${base}/${asset}"; \
    curl -fsSL -o /tmp/zrok-checksums.sha256 "${base}/checksums.sha256.txt"; \
    # Verify the downloaded tarball against the published checksum (fail build on mismatch).
    # Checksum lines prefix the asset with `./`; match either a space or slash before it.
    ( cd /tmp && grep -E "[ /]${asset}\$" zrok-checksums.sha256 | sha256sum -c - ); \
    # zrok v2 ships the binary as `zrok2`; extract it and symlink `zrok` so both
    # names resolve (belt-and-suspenders with the dual-binary runtime resolver).
    tar -xzf "/tmp/${asset}" -C /usr/local/bin zrok2; \
    ln -sf zrok2 /usr/local/bin/zrok; \
    rm "/tmp/${asset}" /tmp/zrok-checksums.sha256; \
    zrok2 version; \
    zrok version

# 1.3a CodeGraph code plane (OPT-IN; change: add-codegraph-code-plane, design D7). Lean default
# image: with CODEGRAPH_ENABLED=0 (default) nothing is installed and the code plane is a clean
# no-op. Build with `--build-arg CODEGRAPH_ENABLED=1` for a fat image carrying a pinned
# `codegraph` on PATH (ladder rung 2) — no runtime network dependency, air-gap friendly.
# `npm install -g` (arch auto, same mechanism as pi/openspec below) was chosen over a zrok-style
# tarball: CodeGraph publishes per-arch npm packages, not single-file release assets.
# Telemetry is DEFENCE-IN-DEPTH here (the driver's spawn env already sets CODEGRAPH_TELEMETRY=0 for
# every install shape): the ENV is unconditional (harmless when the binary is absent) and
# `codegraph telemetry off` persists the choice. `.codegraph/` lives in the mounted workspace
# (no extra VOLUME) and CodeGraph self-ignores it via `.codegraph/.gitignore`.
ARG CODEGRAPH_ENABLED=0
ARG CODEGRAPH_VERSION=1.6.7
ENV CODEGRAPH_TELEMETRY=0 \
    CODEGRAPH_NO_DAEMON=1
RUN set -eux; \
    if [ "${CODEGRAPH_ENABLED}" = "1" ]; then \
      npm install -g "@colbymchenry/codegraph@${CODEGRAPH_VERSION}"; \
      codegraph telemetry off; \
      codegraph version; \
    fi

# 1.3b GitHub CLI (pinned). Spawned/probed by the dashboard git panel.
RUN set -eux; \
    deb_arch="$(dpkg --print-architecture)"; \
    case "${deb_arch}" in \
      amd64) gh_arch="amd64" ;; \
      arm64) gh_arch="arm64" ;; \
      armhf) gh_arch="armv6" ;; \
      *) echo "unsupported arch: ${deb_arch}" >&2; exit 1 ;; \
    esac; \
    asset="gh_${GH_VERSION}_linux_${gh_arch}.tar.gz"; \
    base="https://github.com/cli/cli/releases/download/v${GH_VERSION}"; \
    curl -fsSL -o "/tmp/${asset}" "${base}/${asset}"; \
    curl -fsSL -o /tmp/gh-checksums.txt "${base}/gh_${GH_VERSION}_checksums.txt"; \
    # Verify the tarball against the published checksum (fail build on mismatch).
    ( cd /tmp && grep -E "[ /]${asset}\$" gh-checksums.txt | sha256sum -c - ); \
    rm /tmp/gh-checksums.txt; \
    tar -xzf "/tmp/${asset}" -C /tmp; \
    install -m 0755 "/tmp/gh_${GH_VERSION}_linux_${gh_arch}/bin/gh" /usr/local/bin/gh; \
    rm -rf "/tmp/${asset}" "/tmp/gh_${GH_VERSION}_linux_${gh_arch}"; \
    gh --version

# 1.3c jujutsu (pinned). Spawned/probed by the dashboard jj panel. musl
# static binary runs fine on glibc.
RUN set -eux; \
    deb_arch="$(dpkg --print-architecture)"; \
    case "${deb_arch}" in \
      amd64) jj_arch="x86_64-unknown-linux-musl" ;; \
      arm64) jj_arch="aarch64-unknown-linux-musl" ;; \
      *) echo "unsupported arch: ${deb_arch}" >&2; exit 1 ;; \
    esac; \
    asset="jj-v${JJ_VERSION}-${jj_arch}.tar.gz"; \
    base="https://github.com/jj-vcs/jj/releases/download/v${JJ_VERSION}"; \
    # jj releases publish no checksum manifest (only the tarballs), so unlike
    # zrok/gh there is nothing to verify against; rely on HTTPS + pinned tag.
    curl -fsSL -o "/tmp/${asset}" "${base}/${asset}"; \
    # jj tarball stores the binary as ./jj (not bare jj like zrok).
    tar -xzf "/tmp/${asset}" -C /usr/local/bin ./jj; \
    rm "/tmp/${asset}"; \
    jj --version

# ============================ app stage ====================================
FROM base AS app

# 1.4 Non-root user (UID 1000). node:26 image already ships a `node` user at
# UID 1000; create a dedicated `pi` user instead for clarity.
RUN if getent passwd 1000 >/dev/null; then userdel -r "$(getent passwd 1000 | cut -d: -f1)"; fi \
 && useradd --create-home --uid 1000 --shell /bin/bash pi

# 1.4 Global pi coding agent + openspec (spawned/probed by the dashboard).
# Install must be fatal; the version probes stay non-fatal (grouped so a
# non-zero `--version` can't mask an `npm install -g` failure).
RUN npm install -g @earendil-works/pi-coding-agent@1.11.0 openspec \
 && { pi --version || true; } \
 && { openspec --version || true; }

# 1.4b Flow-plugin e2e peers (change: add-flow-plugin-e2e-tests). The pi-flows
# engine is BAKED here; test-entrypoint.sh wires it per PI_TEST_PEERS (both) so
# the L3 harness can drive real flows. The Claude peer package is no longer baked
# (change: retire-anthropic-messages-bridge). Kept non-fatal on version probe,
# fatal on install, same as the pi install above.
# >= 0.8.1: no project-local skill sync at session_start and a no-op
# setEditFlowFlag on an unchanged value, so flows leaves repos clean
# (change: stop-flows-edit-mode-project-writes).
# >= 0.10.0: fan-out, multi-route decisions, `skipped`, `flow:decision` — the
# `e2e:fanout` fixture needs them (change: update-flows-plugin, task 7.1).
ARG PI_FLOWS_VERSION=0.14.0
# pi-dashboard-subagents is the ONLY producer of `tool_execution_update` for a
# subagent: its `extensions/agent.ts` drives `createProgressEmitter` ->
# `progress.schedule(details)` into the tool's `onProgress` callback. Without it
# the collapse scenarios (P2/F4) have no workload and pass vacuously.
# See change: collapse-superseded-tool-execution-updates.
# >= 0.7.0: background runs (`run_in_background`, `details.background`) for the
# background-subagents L3 spec. See change: show-background-subagents-in-dock.
# >= 0.8.1: `ask_parent` + `AgentControl` wait/reply with bg ids, `subagents:mail` /
# `subagents:run` entries. See change: background-subagent-ux.
ARG PI_DASHBOARD_SUBAGENTS_VERSION=0.8.1
RUN npm install -g \
      "@blackbelt-technology/pi-flows@${PI_FLOWS_VERSION}" \
      "@blackbelt-technology/pi-dashboard-subagents@${PI_DASHBOARD_SUBAGENTS_VERSION}" \
 && ls -d /usr/local/lib/node_modules/@blackbelt-technology/pi-flows \
         /usr/local/lib/node_modules/@blackbelt-technology/pi-dashboard-subagents

# Enable corepack so `pnpm` resolves to the version pinned by the root
# package.json `packageManager` field (pnpm@11.15.1). The global `npm install
# -g` tool installs above stay npm (Column C-style user installs).
# Node 25+ no longer bundles corepack, so install a pinned copy first.
# See change: raise-node-floor-to-26.
ARG COREPACK_VERSION=0.36.0
RUN npm install -g "corepack@${COREPACK_VERSION}" && corepack enable

WORKDIR /app

# 1.5 Install deps + build the web client. Copy package manifests first for
# layer caching, then the full source.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Root tsconfigs that every package extends (../../tsconfig.base.json).
COPY tsconfig.base.json tsconfig.json ./
# Root scripts/ (postinstall: maybe-patch-package + fix-pty-permissions) and
# patches/ (replayed by patch-package during install).
COPY scripts ./scripts
COPY patches ./patches
COPY packages ./packages
# Faux model fixture (provider + scenario catalog). test-entrypoint.sh stages
# these as a global auto-discovered pi extension under PI_E2E_SEED so UI-spawned
# sessions drive a key-free faux model. See change: add-e2e-faux-model-roundtrip.
# qa/ in full (not just fixtures) because qa/scripts/*.mjs is part of the module
# graph the dead-code oracle analyses.
COPY qa ./qa
# Dead-code oracle inputs. Knip's verdict is only reproducible against the SAME
# tree: analysing a subset silently changes the counts, so every tree the
# knip.json entries name must be present or the harness answers a different
# question than the host does.
# NOTE: `.pi/skills` ONLY — never `.pi/settings.json`, which pins a host
# absolute path for its extension packages and would break container sessions.
# playwright.config.ts roots tests/e2e/global-setup.ts, and Knip's
# GitHub-Actions plugin reads .github/workflows/*.yml to root the scripts they
# invoke (e.g. scripts/sync-versions.js). Without either, the container reported
# 13 unused files / 233 exports against the host's 10 / 227.
COPY knip.json knip-baseline.json playwright.config.ts ./
COPY tests ./tests
COPY public ./public
COPY .github ./.github
COPY .pi/skills ./.pi/skills
COPY --chmod=0755 docker/entrypoint.sh /usr/local/bin/entrypoint.sh
# Sourced by both entrypoints so the deployment and the test harness supervise
# the detached daemon identically.
COPY --chmod=0755 docker/supervise-daemon.sh /usr/local/bin/supervise-daemon.sh
COPY docker/scripts ./docker/scripts

# Opt-in: keep `fixture: true` plugin clients (demo-plugin) in the production
# bundle. Empty by default, so the deployment image is unchanged; the test
# overlay (compose.test.yml) passes "1". Visible to the RUN below as an env var.
# See change: expose-plugin-credential-and-oauth-seams (D8).
ARG PI_DASHBOARD_FIXTURE_PLUGINS=""
# pnpm re-resolves the full platform optional-dep tree from pnpm-lock.yaml
# (so the npm/cli#4828 lockfile-nuke hack — which dropped
# @rollup/rollup-linux-x64-gnu on the linux build — is no longer needed).
# The client `vite build` (run by pnpm's prepare) outgrows Node's ~2 GB default heap in the container.
RUN export NODE_OPTIONS=--max-old-space-size=4096 \
 && pnpm install --frozen-lockfile \
 # The Linux keyring binding statically links libdbus (AFL-2.1 OR GPL-2.0-or-later);
 # its LICENSE.third-party.md ships in node_modules and nothing below prunes it.
 # Fail the build if it is ever missing. See change: encrypt-credentials-at-rest (D5).
 && ls /app/node_modules/@napi-rs/keyring-linux-*-gnu/LICENSE.third-party.md >/dev/null \
 && pnpm run build \
 # Link the root package so `pi-dashboard` is on PATH.
 && npm link \
 # 1.5 Drop build toolchain — not needed at runtime (~200 MB saved).
 && apt-get purge -y --auto-remove build-essential python3 \
 && rm -rf /var/lib/apt/lists/* \
 && chown -R pi:pi /app

# The VOLUME paths below are created by the VOLUME instruction itself, as ROOT,
# regardless of the USER in force — and a fresh named volume inherits that
# root:root ownership on first use, which a container running as `pi` cannot
# write. Create them here, owned by pi, so the copy-on-first-use hands the
# volume to the user that actually runs.
# /home/pi/.pi-key holds the credential data key file (mode 0700 dir, 0600 file) on
# its OWN volume, so a copy of the /home/pi/.pi state volume carries no key.
# See change: encrypt-credentials-at-rest (design D6).
RUN mkdir -p /home/pi/.pi /home/pi/.zrok2 /home/pi/.pi-key \
 && chown pi:pi /home/pi/.pi /home/pi/.zrok2 /home/pi/.pi-key \
 && chmod 0700 /home/pi/.pi-key

# Out-of-root fixture dir for the agent path-gate e2e (tool-read-outside-grantable).
# See change: ask-agent-file-access-in-chat.
RUN mkdir -p /srv/fixtures-outside && printf 'outside-a\n' > /srv/fixtures-outside/a.txt \
 && printf 'outside-b\n' > /srv/fixtures-outside/b.txt && chown -R pi:pi /srv/fixtures-outside

USER pi
ENV HOME=/home/pi

# 1.6 Network + storage surface.
EXPOSE 8000 9999
VOLUME ["/home/pi/.pi", "/home/pi/.zrok2", "/home/pi/.pi-key"]

# 2.3 Entrypoint seeds auth, starts tmux, execs pi-dashboard.
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
# 1.6 Default command — entrypoint passes these through to pi-dashboard.
CMD ["start"]
