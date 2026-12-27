# Design

## Context

See proposal.md for the bug. How options travel today:

- Notification: `onSessionUpdate` picks the v1 normaliser or the v2 parser by the negotiated protocol (`packages/server/src/acp-bridge/acp-session-adapter.ts:219-222`). The normaliser has no case for `config_option_update` and passes it to the parser unchanged (`packages/shared/src/acp/normalize-v1.ts:77`).
- `session/new` response (`acp-session-adapter.ts:409-411`) and `session/set_config_option` response (`acp-session-adapter.ts:306`) build a `config_option_update` object and call `parseSessionUpdate` directly.
- The normaliser runs outside the `try` of `parseSessionUpdate`, and `onNotification` is called without a `try` (`packages/server/src/acp-bridge/acp-connection.ts:156-164`). An exception in the mapping would escape into the stream handler of the adapter host, which is the server process itself for a non-durable session.
- `protocol` is already set when the `session/new` response is read, in the same `handshake` function (`acp-session-adapter.ts:405-411`).
- The outgoing request sends the option's `configId` from our model (`acp-session-adapter.ts:304`), so the mapped value must be exactly the string the agent sent.

## Goals / Non-Goals

**Goals:**

- One place that knows the v1 field name, used by all three sources.

**Non-Goals:**

- A looser v2 parser. `parseSessionUpdate` stays the v2 model and still needs `configId`.
- Tolerating a malformed option inside a valid list. One malformed option still turns the update into `unknown`, as today.

## Decisions

- **Map in the v1 normaliser, not in the parser.** A fallback in `parseConfigOption` would be one line, but would also accept `id` from a v2 agent and leave the two responses outside the normaliser, ready for the next v1 difference.
- **One adapter helper for all inbound updates.** It chooses normaliser or parser by `protocol`; the notification and both responses use it.
- **A string `id` wins over `configId`; otherwise `configId` is kept.** `id` is the field that v1 defines.
- **A config option update does not end a run of message chunks**, as today; the new branch leaves the run state of the normaliser alone.
- **The mapping only touches what it can read.** `configOptions` that is not an array, and entries that are not objects, go to the parser unchanged, which already returns `unknown` for them.
- **An update that stays malformed after mapping keeps the agent's original object in `unknown.raw`**, as the `acp-update-model` spec asks.
- **The fake agent stays on "notification only" by default and gets a knob for "response only".** Each path is then tested alone; sending both would let one path hide a failure in the other. The default keeps the empty list in the response, which a real v1 agent would not send; that works only because options are merged. It keeps the values set earlier in the session, so a second change does not reset the first.

## Seams under test

- `createV1Normalizer().update(raw)` (`packages/shared/src/acp/normalize-v1.ts`): catches a wrong field mapping. Misses a caller that bypasses it.
- `parseSessionUpdate(raw)` (`packages/shared/src/acp/update-model.ts`): catches a v2 parser that became looser. Misses everything specific to v1.
- `createAcpSessionAdapter` through the existing test harness with the fake agent (`packages/server/src/acp-bridge/__tests__/adapter-harness.ts`): catches a source that bypasses the normaliser, and a wrong outgoing `configId`. Misses real agents, because the fake follows our reading of the schema.
- The model chip in the browser, through the Playwright harness with the same fake agent (`tests/e2e/acp-session.spec.ts`): catches a break between the adapter and the picker. Misses everything the fake does not send.
- The fixture files `querymt-v1.json` and `querymt-v2.json`: catch a fixture that goes back to the wrong field name. Miss other schema differences.

## Risks / Trade-offs

- [The fake agent encodes our reading of the schema, as it did when it hid this bug] → a test pins the field name in both fixtures, and a manual check after the merge runs a real v1 agent.
- [A v1 agent sends both fields with different values and expects `configId` back] → accepted; `id` is what v1 defines, and no such agent is known.
- [The option id comes from an untrusted agent] → it is only a `Map` key and is sent back to the same agent; line length stays capped by `acp.maxLineBytes`. No new sink.

## Findings outside this change

All three exist today for agents that send `configId`, and become reachable for v1 agents that follow the protocol. No change owns them yet.

1. Options are merged by id and never removed (`applyConfig`, `packages/shared/src/acp/update-model.ts:509-512`). When a model change makes the agent drop an option, for example `effort`, the old thinking level stays visible and choosing a level ends in an error from the agent. A replace needs care, because `current_mode_update` is mapped to an update with a single option (`normalize-v1.ts:89-92`) and must not wipe the others.
2. An agent that offers a `thought_level` option but no `model` option does not get its level into the session record: `model_update` is sent only with a model (`acp-session-adapter.ts:167-171`), and the server takes the level from `model_select` only with a model (`packages/server/src/session/event-status-extraction.ts:142-153`).
3. The list of thinking levels in the picker does not come from the agent. `modelInfos` sends no supported levels (`packages/server/src/acp-bridge/models.ts:18-27`), so the picker offers its fixed levels (`packages/client/src/components/settings/ThinkingLevelSelector.tsx:14,21-23`). A level the agent does not know ends in an error from the agent, and a level with another name cannot be chosen.
