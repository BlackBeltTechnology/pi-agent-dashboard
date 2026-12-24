# Proposal

## Why

The team wants its pi-dashboard servers to reach each other and their owners through one shared, self-hosted place. [Buzz](https://github.com/block/buzz) (Block, Apache-2.0) already provides the server, channels, history and apps. What is missing is a way for a dashboard to join it as an agent and tell its owner when a message arrives, and let the owner answer without switching apps.

A spike on 2026-12-22 against a real Buzz 0.3.0 relay and two isolated dashboards showed that this works: each dashboard joined under its own identity, a mention appeared as a dashboard popup, and messages sent while a dashboard was off arrived after it restarted. A script using one dashboard's identity also posted a message that popped up in the other.

## What Changes

- **New bundled plugin `packages/buzz-plugin`** (id `buzz`), off by default. One dashboard is one Buzz agent.
  - **Identity:** the plugin generates its own key and keeps it in the encrypted plugin credential store. Settings shows the public key and the command a Buzz owner runs to admit it.
  - **Connection:** one outbound connection to one relay, with reconnect, catch-up of missed messages and a visible status.
  - **Channels:** lists the channels the agent has been added to. Each is set to **mentions** (default), **all** or **off**.
  - **Unread list:** a `/buzz` page with received messages, mark-read and mark-all-read. It is reached from the bell, the popup, the device alert and the settings page. The user sees it as "Team messages".
  - **Sending:** on the `/buzz` page the user writes to a channel, mentions members and replies to a message. The message is signed by the dashboard's agent identity, and the page says so.
  - **Popup:** a toast in open dashboard tabs, summarised when several messages arrive together.
  - Mockup: mockups/2026-12-23-team-messages (in this change).
- **A plugin section in the notification center (core):** unread messages get a "Team messages" section in the bell, which opens the page. The bell shows its dot for them. This needs a new plugin slot in the center that `centralize-notification-center` builds.
- **Plugin popups (core):** a popup may carry a second line.
- **Device alerts for plugins (core):** a new server-side seam lets a plugin send a notice through the existing push transports (Web Push, FCM, webhook). Today push supports session events only. Message text is left out of device alerts unless the user turns it on.
- **Switching off (core):** a new server-side seam tells a loaded plugin that it was disabled or enabled, so the connection really closes. Today a disabled plugin keeps running until the next restart.
- **Operator check for plugins (core):** a new predicate that also respects the tier of signed-in users on a trusted network. The existing one lets them through whatever their tier.
- **People only:** an incoming Buzz message never starts a session, reaches a model or runs anything, and nothing is sent automatically or by an agent tool. The plugin has no bridge entry and registers no agent tools.

Non-goals (left out to keep this change small; each can follow separately):

- Private one-to-one messages. They were not tested in the spike.
- Sending under a person's own Buzz identity instead of the dashboard's.
- Letting agents send messages. That needs an approval design.
- Editing or deleting sent messages.
- Sharing files, session logs, credentials or vault entries through Buzz.
- Driving a session from a Buzz message.
- Several dashboards acting as one agent.
- Installing or operating the Buzz server.

## Capabilities

### New Capabilities

- `buzz-connector`: the dashboard's Buzz identity, relay connection, channel selection, message intake, unread list, popup and sending.

### Modified Capabilities

- `push-notifications`: MODIFIED "Push trigger gating and cadence" so plugin notices are a second, separate source of pushes, and "Service worker push handler" so a notification only opens the dashboard's own pages. ADDED plugin notice payload, delivery, limits and identity rules.
- `plugin-host-api`: ADDED the optional device-notice, activation and operator-check seams on the server plugin context, with a host API minor bump.
- `event-wiring`: MODIFIED "Unread trigger site is the single push hook" to cover session pushes only.
- `notification-center` (created by `centralize-notification-center`): MODIFIED the section list and the bell's dot for plugin sections.
- `dashboard-shell-slots`: ADDED the notification center section slot. MODIFIED "Plugins can raise a host toast" with an optional second line.

## Impact

- **New:** `packages/buzz-plugin/` (server, client, shared, config schema, tests).
- **Core:** `packages/server/src/push/` (notice dispatch and payload type), `packages/server/src/server.ts`, `packages/server/src/routes/plugin-activation-routes.ts`, `packages/server/src/routes/plugin-config-routes.ts` and `packages/server/src/config-api.ts` (seam wiring), `packages/dashboard-plugin-runtime/src/server/server-context.ts`, `packages/shared/src/dashboard-plugin/host-api.ts`, `public/sw.js` (notification tag).
- **Core client:** the notification center panel and bell from `centralize-notification-center`, `packages/shared/src/dashboard-plugin/slot-types.ts`, `packages/dashboard-plugin-runtime/src/slot-consumers.tsx`, `packages/client/src/components/shell/PluginToastHost.tsx`, `packages/client/src/components/primitives/Toast.tsx`.
- **Order:** blocked by `centralize-notification-center`.
- **Registration of a bundled plugin:** `packages/server/package.json`, `packages/client/package.json`, `knip.json`, `vitest.config.ts`, generated plugin registry.
- **Dependency:** `nostr-tools` (Unlicense), used only for signing and verifying events. The socket uses `ws`, already in the repo.
- **Network:** one outbound WebSocket to the configured relay, only when the plugin is enabled and configured. No new listening port.
- **Compatibility:** additive. With the plugin off, nothing connects and existing push behaviour is unchanged. Webhook receivers can see a new payload `type` (`plugin_notice`) once a plugin sends notices.
- **Migration:** none.
- **Rollback:** disable the plugin to close the connection. Reverting the change leaves an unused credential record and an unused data folder. The agent stays a Buzz member until a Buzz owner removes it.
- **Known limits of Buzz 0.3.0, found in the spike:** removing a member from the relay does not cut an open connection (messages still arrived 90 seconds later), while removing it from the channel does. Files in a private channel stay downloadable by a removed member. The user guide documents the safe removal steps.
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/buzz.mdx (new page)
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/mobile-pwa.mdx (device alerts can come from plugins)
- Docs: screens
- Docs: catalog

## Discipline Skills

- `security-hardening`: a private key, untrusted text from other people and agents, and message content leaving through push.
- `observability-instrumentation`: a long-lived outbound connection and a new push source. Log state, counts and outcome codes, never keys or message text.
- `doubt-driven-review`: the device-notice seam is public plugin API and hard to take back.
- `scenario-design`: reconnect, catch-up and removal cases.
- `review-code`: before commit.
