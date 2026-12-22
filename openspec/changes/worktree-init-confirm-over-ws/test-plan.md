# Test Plan — worktree-init-confirm-over-ws

Stage: design   Generated: 2026-12-22

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | Operator socket only | decision-table | L1 | automated | real gateway; untrusted hook; sockets: (a) live capability + operate, (b) no capability while (a) is connected, (c) capability + control tier | each sends `worktree_init_confirm` with the current hash | (a) `ok: true` and `isTrusted` true; (b) `not_operator`, also for an unknown `cwd`; (c) no frame; (b) and (c) leave both trust stores empty; the hook's marker file never appears |
| E2 | Scope rules | EP | L1 | automated | operator socket; `scope` omitted, `"project"`, `"session"`, then `"Session"`, `"permanent"`, `""`, `5`, `null` | confirm with the current hash | omitted and `project`: key in `worktree-init-trust.json`; `session`: trusted, file has no key; the other five: `bad_request`, nothing stored |
| E3 | Malformed message | BVA | L1 | automated | `requestId` of 0, 1, 128, 129 chars and a number; `cwd` of 0, 4096, 4097 chars and one with NUL; `hash` of 0, 128, 129 chars | operator socket sends each | `requestId` 0, 129 or a number: no frame; bad `cwd` or `hash`: one `bad_request`; lengths 1, 128 and 4096 are not `bad_request`; nothing stored |
| E4 | Hook changed since shown | state-transition | L1 | automated | hash of hook A; settings then rewritten to hook B | operator confirms with hash A | `hash_mismatch`; neither A nor B is trusted |
| E5 | Folder checks | decision-table | L1 | automated | (a) folder outside the known set with a hook, (b) known folder without a hook | operator confirms | (a) `cwd_not_admitted`; (b) `no_hook`; nothing stored |
| E6 | Symlinked folder | EP | L1 | automated | known non-git folder with a hook, named through a symlink | confirm the symlink path, then `POST /init` with the same path | `ok: true`, then `ran: true` |
| E7 | HTTP refuses `confirmHash` | decision-table | L1 | automated | `confirmHash` = current hash, wrong hash, `""`, `null`; hook untrusted, then trusted | `POST /api/git/worktree/init` | 400 `confirm_over_ws` in all eight cases; no marker file; the untrusted hook stays untrusted |
| E8 | cwd admission precedes the refusal | decision-table | L1 | automated | unknown folder and a `confirmHash` | `POST /api/git/worktree/init` | 400 `cwd_unknown` |
| E9 | Verb classification | EP | L1 | automated | verb `worktree_init_confirm` | read the tier, scope, road, MCP denylist and generated bus-client tables | `operate`; non-session; `access.write`; denylisted; present in generated verbs with a server receiver |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | Run only after `ok` | state-convergence | L1 | automated | button and prompt host, untrusted hook, fake socket | pick "This session"; hold the result, then answer `ok: true` | while held: the prompt's choices are disabled, no run chip shows, one `POST /init` so far; after: exactly one more `POST /init`, without `confirmHash` |
| F2 | Hook changed under the prompt | state-transition | L1 | automated | prompt open for hook A | server answers `hash_mismatch`, next `POST /init` returns `init_untrusted` with hook B | the prompt is open again and shows B's command |
| F3 | Refused approval wording | decision-table | L1 | automated | each refusal code of the spec except `hash_mismatch`, plus `confirm_timeout` and `connection_lost` | the confirm settles with it | the expanded banner shows the D10 title and sentence for that code and a Retry; the text contains neither the code nor "Init failed"; no run request |
| F4 | Other surfaces of a refusal | decision-table | L1 | automated | a `refused` and an `unconfirmed` run, so the multi-run list shows; banner once compact, once expanded | render `FolderActionBanner` and `WorktreeInitStack` | the compact chip and the list rows read "Script not approved" / "Approval not confirmed", the chip with the shield glyph; the expanded banner's live region holds the sentence; "Init failed" and the code appear nowhere |
| F5 | Never queued | state-transition | L1 | automated | `useWebSocket` with a reconnecting socket | `send(worktree_init_confirm)`, then the socket opens | verdict `rejected`; zero frames of that type on the new socket |
| F6 | Socket lost | state-transition | L1 | automated | confirm pending; (a) the socket closes, (b) the server URL changes while the new socket still waits for its ticket | the event | the confirm settles as `connection_lost` without advancing timers; a late result for it changes nothing |
| F7 | No answer | BVA | L1 | automated | confirm pending, fake timers | advance to 14 999 ms, then 15 000 ms | still busy at 14 999; failed at 15 000 |
| F8 | Retry after a lost answer | state-transition | L1 | automated | "Approval not confirmed" shown; `POST /init` then (a) runs, (b) answers `init_untrusted` | click Retry | (a) the run chip shows and no prompt opens; (b) the prompt opens and the failed state is gone |
| F9 | Compact chip can approve | state-transition | L1 | automated | compact `FolderActionBanner` with the prompt host; (a) untrusted hook, (b) refused approval, (c) confirm answered with `hash_mismatch`, (d) `ok`, then the run answers `init_untrusted` | open the chip, then (a) "Review & trust", (b) Retry, (c) and (d) "This session" | the prompt is in the document in all four, with the current hook's command |
| F10 | "Always" notice | decision-table | L1 | automated | choice "Always for this folder"; the run request is held | confirm answers (a) `ok: true`, (b) `not_operator` | (a) "The setup script runs for new worktrees here. Change this in Folder settings." is visible beside the run chip; (b) that text never renders |
| F11 | Whole flow in a browser | state-convergence | L3 | automated | harness fixture `sample-hook-ok`, untrusted; extends the existing S14 test, because a container can use that untrusted state once | Initialize, "This session" | the page sends `worktree_init_confirm`; the run chip shows and then clears; no `POST /init` body carries `confirmHash` |
| F12 | Session trust ends with a restart | state-transition | L3 | automated | known folder pinned with `piTrust: false`; page WebSocket confirms with `scope: "session"`, `piTrust: true` | restart the dashboard | live count 1 before and 0 after; the folder is never in the snapshot keys |
| F13 | Double click | state-transition | L1 | automated | trusted hook needing init; `POST /init` held open | click the button twice in one tick | one `POST /init` |
| F14 | Server switch | state-transition | L1 | automated | (a) prompt open, (b) confirm pending, (c) first `POST /init` pending and answering `init_untrusted` late | the app switches to another server | no prompt is in the document and no `POST /init` or confirm goes to the new server |
| F15 | Row status after approval | state-convergence | L1 | automated | compact banner, untrusted hook; init-status reports trusted and initialized once the run ended | approve, let the run finish and its flash end | the banner and its chip are gone, not back at "Re-trust needed" |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Capability lost during admission | fault-injection (delay) | L1 | automated | admission held open; the operator socket closes meanwhile | admission completes with admit | both trust stores empty |
| X2 | Admission undecided | fault-injection (abort) | L1 | automated | admission returns `indeterminate`, then throws | operator confirms | `cwd_admission_unavailable` once per confirm; nothing stored; no unhandled rejection |
| X3 | Trust write fails | fault-injection (abort) | L1 | automated | trust file cannot be written, with and without a pi mirror | `project` confirm | `trust_not_recorded`; the hook is untrusted; one log line with a redacted reason that has no home path |
| X4 | Only the pi snapshot fails | fault-injection (abort) | L1 | automated | snapshot write throws after the trust was stored | `project` confirm | `ok: true`; `isTrusted` true; one warning logged |
| X5 | Unexpected failure | fault-injection (abort) | L1 | automated | config-root resolution rejects | operator confirms | one `internal_error`; nothing stored; no unhandled rejection |
| X6 | Backpressure | fault-injection (delay) | L1 | automated | asking socket's send buffer above the shed limit | operator confirms, then the buffer drains | the result frame arrives after the drain |

---

## Coverage summary

- Requirements covered: 8/8
- Scenarios by class: edge 9 · perf 0 · frontend 15 · error 6
- Scenarios by level: L1 28 · L2 0 · L3 2
- Scenarios by disposition: automated 30 · manual-only 0
- No performance rows: the change sets no latency or load requirement beyond the 15 s client limit (F7).

## New infra needed

- none
