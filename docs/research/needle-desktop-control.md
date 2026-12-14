# Research Dossier — Desktop control: Needle router, agent-desktop, desktape port

Research dossier. Explore-mode → OpenSpec change `desktop-tape-replayer`. No impl in this doc.
Date: 2026-12-10.
Goal: find fast model/tooling for desktop control. Evaluate Cactus Needle 2/3 as intent router for agent-desktop. Assess adapting ITLine desktape. Produce OpenSpec change.
Sources: `cactuscompute.com/blog/needle-2` (2026-08-09), `cactuscompute.com/needle`, `arxiv 2607.18363`, `agent-browser.dev/desktop`, `github.com/itlinekft/aiplus-desktape` (commit `e222b76`, 2026-12-09), `cua.ai/docs/cua-driver`, `github.com/trycua/cua`, `pypi cactus-compute 4.3.1`, `docs/models/llm.md`.
Raw evidence: `/tmp/needle3/` (`proto.py`, `eval.py`, `eval2.py`, `eval3.py`; copy to raw evidence dir outside repo). Desktape clone `/tmp/desktape`.
Related: `docs/models/llm.md` (Needle 2 row), `docs/research/cactus-whistle-hungarian.md`, `packages/extension/.pi/skills/browser/references/desktop.md`, `openspec/changes/desktop-tape-replayer/`.

Legend: **[V]** = verified first-hand (run / file / byte-level), **[D]** = vendor-documented claim, **[H]** = hypothesis / inference to test.

---

## 1. Question and verdict

- Need: cheap, fast path for simple desktop verbs (`click`, `type`, `key`, `scroll`, `launch`, `quit`).
- Needle cannot pick UI elements: no vision, no snapshot reading. [H→V via eval]
- Verdict: Needle = router for simple verbs. Larger model authors and repairs tapes. [V]
- Chosen: tape replayer on agent-desktop + Cua backend. New package. Via OpenSpec. [V]

## 2. Model landscape [D]

- `docs/models/`: no computer-use specialist listed.
- Claude Opus 5.5: "#1 agentic coding + computer use". Cloud. Expensive.
- Gemini 3.6 Flash: fast general model.
- GPT-6 Luna: cheapest GPT-6, ~7c/task.
- Local small: Mimo 2.6 Flash, Okami 1.0, Nanobeg 4.2.
- Web search leads, unverified, some names doubtful. Treat all as [H]:
  - UI-TARS 7B (~1.6 s p50).
  - Fara-7B (~16 steps vs ~41 baseline).
  - Claude Haiku (~1.7 s p50).
  - Agent S, OpenCUA.

## 3. Needle 2 [D]

Source: `cactuscompute.com/blog/needle-2`, 2026-08-09.

- 45M params. 14 MB single binary. ~28 MB RAM.
- Features: tool calling, device use, structured extraction.
- Architecture: Simple Attention Network (arXiv 2607.18363).
- Quant: CQ2 2-bit Cactus Quants. Applied pretrain → posttrain on weights, activations, KV cache.
- Train: 115B-token pretrain. 38B post-train compact reasoning traces. Data = consumer device actions + extraction.
- Speed: 500 tok/s Pi 5. 700 tok/s phone. 1500 tok/s VR.
- Bench (vendor, f16 vLLM baselines):
  - DroidCall 17.0 (FunctionGemma 17.5, LFM2.5 11.0).
  - Seal-Tools in-domain 32.6. Out-of-domain 28.7.
  - Fine-tune gain +21..58 pts.
- Not trained for general function calling. BFCL general/enterprise = out of distribution.
- Needle 1 (May 2026): 26M. Distilled from Gemini 3.1. Enc-dec, pure attention, no FFN.

## 4. Needle 3 [D]

Source: `cactuscompute.com/needle`.

- 8–29 MB binary. 29–121M params. 2–20 layer "laddered" sub-networks. CQ2.
- Training: 360B-token proprietary structured data.
- Features:
  - Tool calls.
  - Structured extraction (grammar-guaranteed parse).
  - Text embedding.
  - Calibrated confidence head. Floor 0.1. `suppressed_calls`.
  - Triggers (regex): restrict whole turn, force a call.
- Speed Pi 5: 400–4k tok/s decode. 1–10k tok/s prefill.
- 4L tuned 1 epoch ≈ DeepSeek V4 Flash (vendor claim).
- Listed use: includes "Computers".
- Install: `pip install cactus-compute` → 4.3.1 [V].

## 5. Local prototype [V]

Env:
- macOS arm64. Python 3.13 venv `/tmp/needle3`. `cactus-compute 4.3.1`.
- `CACTUS_TELEMETRY=0` set (pkg sends anon usage counts).
- Dry-run only. Nothing executed on desktop.

API:
- `agent.complete()` manual loop.
- Call `agent.reset()` between independent requests.

### Eval 1 — generic (28 items, 9 tools)
- Run 1: 25/28. Run 2: 24/28. Cross-process non-determinism ≈ ±1 item.
- Multi-step 5/5. Refuse 5/5. Median 32 ms/call.

### Eval 2 — original vs tuned descriptions (86 items, 2 passes)
- Original 62/86. Tuned 67/86.
- Quit synonyms 6/20 (weak). url 2/10 → 8/10 after tuning.
- Within one process both passes identical. Cross-process drift only.

### Eval 3 — agent-desktop shaped (82 items, 14 tools)

| Step | Score | Notes |
|---|---|---|
| Baseline | 60/82 (73%) | quit synonyms fixed (8/8) via description synonyms. `type→clipboard_set` 0/5. `wait` 0/2. `key` 3/7. `scroll` 1/4. |
| + anchored trigger regex | 67/82 | `type` 5/5. `wait` 2/2. `clip` 4/4. Multi-step regressed 7→5 (trigger restricts whole turn). Refusals 11→9 (forced calls on nonsense, conf ≈0.03). |
| + quote-aware clause splitter + executor fixes | 75/82 (91%) | Restore `@` on refs. Default scroll amount 3. Multi 10/10. `key` 7/7. Refuse 8/12. |

Refuse misses (8/12 → 4 misses): all conf ≤0.11 except `go to github.com` at 0.66.

Remaining misses:
- `bring Slack to front` → `launch`.
- `hit @e9` → `clipboard_set`.
- `scroll up 5` → returned `down`.
- No URL tool. `go to github.com` → launched app.

### Confidence calibration (eval 3)
- Correct calls: conf ≈0.6 mean. Wrong: ≈0.4 mean.
- Gate ≥0.7: precision 1.00, acts on ~35% of calls.
- Gate ≥0.5: precision 0.94, acts on ~61% of calls.
- Nothing reaches 0.9.

### Latency
- Median ~29 ms/call (eval 3).

### Caveats
- Eval set authored, tuned, tested on same items → optimistic. [V]
- Held-out set required before any routing claim. [H]

### Lesson
- Broad trigger `open|launch|start` misrouted `start a timer` (conf 0.20).
- Keep triggers anchored. Single-intent only.

## 6. agent-desktop [D]+[V]

Source: `agent-browser.dev/desktop`.

Command surface, 61 commands / 12 groups:
- App + window: `launch`, `close-app`, `list-apps`, `list-windows`, `focus-window`, `resize-window`, `move-window`, `minimize`, `maximize`, `restore`.
- Observation: `snapshot`, `find`, `get`, `is`, `screenshot`, `list-displays`, `list-surfaces`, `open-system-surface`.
- Interaction: `click`, `double-click`, `triple-click`, `right-click`, `type`, `set-value`, `clear`, `focus`, `select`, `toggle`, `check`, `uncheck`, `expand`, `collapse`.
- Scroll: `scroll`, `scroll-to`.
- Keyboard: `press`. `key-down`/`key-up` reserved, fail-closed.
- Mouse: `hover`, `drag`, `mouse-move`, `mouse-click`, `mouse-wheel` need `--headed`. `mouse-down`/`mouse-up` reserved.
- Notifications. Clipboard. `wait`.
- System: `status`, `permissions`, `version`, `skills`, `session`, `cursor-overlay`, `trace`.
- Sandboxes. `batch`.

Platforms:
- macOS 13+ (AX).
- Windows 10 1809+ (UIA).
- Linux Ubuntu 24.04+ (AT-SPI).

Properties:
- No model inside. No recording.
- Refs `@<snapshotId>:eN`. Expire per snapshot.

Local install [V]:
- `npm i -g agent-desktop` installed.
- Postinstall blocked. `npm rebuild -g agent-desktop` fixes slow Node launcher (~125 ms/call → fast).
- `agent-desktop status` → accessibility denied.

macOS TCC root cause [V]:
- TCC charges responsible process = `pi-dashboard.app`.
- App unsigned → always denied.
- Fix per `docs/faq.md`:
  1. `codesign --force --deep --sign - /Applications/pi-dashboard.app`
  2. `tccutil reset Accessibility com.blackbelt-technology.pi-dashboard`
  3. `tccutil reset ScreenCapture com.blackbelt-technology.pi-dashboard`
  4. Restart app. Re-grant.
- Done 2026-12-10 [V]. Grants still denied until app restart.

## 7. desktape (ITLine) [V]

Clone: `/tmp/desktape`, commit `e222b76`, 2026-12-09.

Repo facts:
- `github.com/itlinekft/aiplus-desktape`. MIT. Python.
- `desktape.py` ≈ 11.8k lines.
- Org `itlinekft` created 2026-09-23. 7 repos.
- Siblings:
  - `aiplus-plugins` — Claude plugin marketplace. JS. Apache-2.0.
  - `aiplus-pilota` — profiles. Python. MIT.

Concept:
- Agent works steps once → YAML tape → replay with zero model tokens.
- Step-verified. Runs as test or captioned video. "VHS for desktop GUIs."
- Early. Format may change.
- Plugin flow needs paid Claude plan.

Backend:
- Cua Driver (`trycua/cua`) over MCP stdio (`cua-driver mcp`). Local or SSH.
- NOT agent-desktop. `docs/related-work.md` lists agent-desktop as different, agent-driven tool.

Driver surface (~15 tools):
- `list_windows` (25 call sites), `get_window_state`, `hotkey`, `type_text`, `bring_to_front`, `press_key`, `scroll`, `click`, `set_window_frame`, `set_value`, `get_desktop_state`, `start_recording`, `stop_recording`, `run_script`, `set_agent_cursor_enabled`.
- 5 separate `call()` impls. Per-OS code. Port = rewrite, not wrap.

Tape format:
- YAML: `name`, `app`, `map`, `steps`.
- Steps: `click`, `type`, `key`, `hotkey`, `set`, `expect`, `absent`, `caption`, `focus`, `tidy`, `window`, `each`, `redact`.
- Selectors: `label`, `role`, `id`, `field`, `nth`.
- Spec: `docs/tape-format.md` (564 lines).

Mapping desktape → agent-desktop [H, to test]:

| Cua / desktape | agent-desktop |
|---|---|
| `list_windows` | `list-windows` |
| `get_window_state` | `snapshot` |
| `bring_to_front` | `focus-window` |
| `click` | `click` |
| `type_text` | `type` |
| `press_key` / `hotkey` | `press` |
| `scroll` | `scroll` |
| `set_value` | `set-value` |
| `set_window_frame` | `resize-window` / `move-window` |
| `start_recording` / `stop_recording` | none |

Loss: video mode (recording) not available on agent-desktop.

## 8. Cua Driver [D]+[V]

Source: `cua.ai/docs/cua-driver`.

- MCP tools: `list_windows`, `get_window_state`, `click` (`element_token`), `type_text`, `press_key`, `hotkey`, `scroll`, `recording`.
- Tokens scoped to (`pid`, `window_id`). Stale after new snapshot.
- macOS 14+.

Install [V]:
- `install.sh` — 131 lines. sha256 `c9056eea6dbbb11749059d5eb506ea800ec761d5337685ec9b307baf72399c51`.
- Delegates to `_install-rust.sh` — 1819 lines.
- Downloads GitHub releases. `SHA256SUMS` check. Optional cosign Sigstore.
- macOS: `/Applications/CuaDriver.app` + LaunchAgent `com.trycua.cua-driver`.
- Default runs `cua-driver connect` → wires Claude Code / Codex / Cursor. Use `--no-connect --no-modify-path`.
- `--require-signature` needs cosign. Not installed. No brew.
- Status: NOT installed as of 2026-12-10.

## 9. Decision and outcome

- User chose: small tape replayer on agent-desktop + Cua backend. New package. Via OpenSpec.
- Created `openspec/changes/desktop-tape-replayer/`:
  - `proposal.md`, `design.md`, `dependencies`, `tasks.md`.
  - Specs: `desktop-tape-replay`, `desktop-control-backend`, `desktop-intent-router`.
  - Validated.
- Needle role: router for simple verbs only.
- Gate ≥0.7 conf → act. Below → fallback to larger model [H].

## 10. Risks

- Needle eval optimistic (same-item tuning). Held-out set missing. [V]
- Needle 3 tool set not final. Fine-tune needed on final set. [H]
- No URL tool → `go to <host>` misroutes to `launch`. [V]
- Desktape format unstable. Early project (org 2026-09-23). [D]
- Per-OS driver code in desktape. Port cost = rewrite. [V]
- macOS TCC: unsigned app always denied. Fix needs app restart. [V]
- Cua install needs cosign decision for `--require-signature`. [H]
- agent-desktop: refs expire per snapshot. Stale ref → failed call. [D]

## 11. Open items

- Held-out eval set. Score before routing claim.
- Fine-tune Needle sub-network on final tool set.
- Cua install. Decide cosign question.
- Restart `pi-dashboard.app`. Re-grant Accessibility + ScreenCapture.
- Verify agent-desktop `type`/`press` on target apps (Slack, browser).

## 12. Links

- https://cactuscompute.com/blog/needle-2
- https://cactuscompute.com/needle
- https://arxiv.org/abs/2607.18363
- https://agent-browser.dev/desktop
- https://github.com/itlinekft/aiplus-desktape
- https://cua.ai/docs/cua-driver
- https://github.com/trycua/cua
