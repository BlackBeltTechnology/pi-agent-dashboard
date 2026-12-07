# settings-open-perf.spec.ts — index

Opt-in (`PW_PERF=1`) budgets. #AP1 (19.130): `/api/config` held 5 s → rail + search + header Server ≤ 200 ms, 20 runs. #AP2 (19.131): `/api/plugins` topped up to 20 add-on pages → `settings-btn` click to Server body p95 ≤ 500 ms, 20 opens. In-page `performance.now()` + rAF; one un-timed warm-up. See change: redesign-settings-ux-and-onboarding.
