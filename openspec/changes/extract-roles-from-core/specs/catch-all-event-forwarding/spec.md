## MODIFIED Requirements

### Requirement: RPC probe channels are kept out of the core forwarding map

An RPC probe channel is one whose emitter passes a mutable object for handlers to fill with a result. Such a channel SHALL NOT be added to the core EventBus rename mapping, to the bridge's merged `EVENT_BUS_MAP`, or to any extra map the bridge passes to its forwarding wiring. Plugin declarations stay governed by `plugin-event-forwarding`. The core alias sub-event `model:expand-alias` is a probe channel. The `roles:*` probe channels are handled by the roles plugin bridge entry, not core, and SHALL still never be forwarded. The removed `role:resolve-model` alias is no longer a channel.

#### Scenario: A probe channel is never a mapping entry
- **WHEN** a channel is added to the core mapping
- **THEN** it SHALL NOT be an RPC probe channel, because "A channel added to the mapping is forwarded without further wiring" would forward it

#### Scenario: Known probe channels are absent from the core forwarded set
- **WHEN** the core forwarded channel set is computed
- **THEN** it SHALL contain none of `flow:list-flows`, `flow:get-agents`, `models:get-available`, `model:resolve`, `model:expand-alias`, `model:alias-providers`, `model:alias-defaults`, `roles:get-all`, `roles:set`, `roles:remove`, `roles:preset-load`, `roles:preset-save`, `roles:preset-delete`, `ui:list-modules`
- **AND** the merged map including the roles plugin's declarations SHALL contain none of them either

#### Scenario: Probe emitted by the bridge itself is not forwarded
- **GIVEN** the forwarding wiring is registered, the session is ready, the bridge is active and connected, and a synchronous handler fills the probe (e.g. sets `probe.flows`)
- **WHEN** `flow:list-flows` is emitted with a probe object through the bridge's facade
- **THEN** no `event_forward` SHALL be sent for it
- **AND** the probe SHALL carry the handler's result
- **AND** a mapped channel such as `subagents:created` emitted on the same wiring SHALL still be forwarded

#### Scenario: Probe emitted by a foreign extension is not forwarded
- **GIVEN** the forwarding wiring is registered, the session is ready, the bridge is active and connected, and the roles plugin bridge entry's synchronous handler fills the probe
- **WHEN** another extension emits `roles:get-all` with a probe object through its own facade
- **THEN** no `event_forward` SHALL be sent for it
- **AND** the probe SHALL carry the handler's result

#### Scenario: Alias sub-event is not forwarded
- **GIVEN** the forwarding wiring is registered, the session is ready, the bridge is active and connected
- **WHEN** core `model:resolve` emits `model:expand-alias` with a probe object and a provider fills `probe.literal`
- **THEN** no `event_forward` SHALL be sent for `model:expand-alias`
- **AND** the probe SHALL carry the provider's literal
