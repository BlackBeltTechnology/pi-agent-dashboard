# packages/tix/cli-schemas

JSON Schema 2020-12. Within `@1` only optional properties may be added (guard: `json-contract.test.ts` E5). No `additionalProperties: false`: consumers must ignore unknown fields.

| File | Purpose |
|------|---------|
| `common@1.json` | `$defs`: ticket, warning, diagnostic, attachment, eventRef, conflict, followUp. Referenced as `common@1.json#/$defs/…`. See change: ticket-handler-cli. |
| `<command>@1.json` | `result` of a command; also `help`, `version`. See change: ticket-handler-cli. |
| `error-<code>@1.json` | `error.details` of a code. See change: ticket-handler-cli. |
