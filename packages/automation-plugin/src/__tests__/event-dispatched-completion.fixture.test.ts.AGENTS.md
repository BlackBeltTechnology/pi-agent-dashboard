# event-dispatched-completion.fixture.test.ts — index

Fixture twin of the flows-owned `flows-run-finalizes-on-forwarded-completion.test.ts`: real `registerPlugin` + a generic `fixture.run` action contribution (emits `fixture:run`, completes on `fixture_complete`); same five finalize assertions (event dispatch, unrelated event, buffered text, idempotent terminal, prompt-dispatch `agent_end`). See change: externalize-flows-and-subagents (D7, task 5.3).
