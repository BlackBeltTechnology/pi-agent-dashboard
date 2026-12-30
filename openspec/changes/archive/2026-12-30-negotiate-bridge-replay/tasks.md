# Tasks

- [x] 1. Protocol: `awaitsReplayPlan`, `replay_plan`, feature flag `replay-plan`
- [x] 2. Server: decide `none` / `full` (design D1), announce the feature, log the plan; tests against a real server
- [x] 3. Gateway: log events and bytes received per replay (D4)
- [x] 4. Bridge: ask, hold, finish on plan, timeout or session end (D2, D3); tests with the real `ConnectionManager`
- [x] 5. Adversarial review of the hold; findings fixed with tests
- [x] 6. Docs, per-file notes, changelog
- [x] 7. Type check, build and repo gates pass; full suite passes except `pytest-quick-tier` (needs `librosa`) and three load-dependent tests that pass alone
