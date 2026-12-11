# DOX — packages/omni-embed

Files in this package. One row per file. Python sidecar (uv project, quick tier tested without torch) + JS bin shim; vitest for shim + wiring invariants, pytest for sidecar behaviour.

Contracts (change: add-omni-embedding-retrieval, design D2/D3):
- Loopback `127.0.0.1`, ephemeral port, bearer token on EVERY request (`/embed`, `/health`). State file `<state-dir>/sidecar.json` mode 0600 `{port,token,pid,model,configHash}`; dir 0700. State dir = `--state-dir` / `$OMNI_EMBED_STATE_DIR` / `<home>/run`; home = `$OMNI_EMBED_HOME` / `~/.pi/omni-embed`.
- `POST /embed` `{kind: query|document, instruction?, items: [{text} | {path, modality: image|pdf-page|audio|video, window?:{start,end}, page?, dpi?}]}` → `{model, dim, vectors}` (L2-normalised, input order). 401 token · 400 item/modality/validation · 403 outside allowlist · 404 missing file · 413 cap · 503 weights absent (names `pi-omni-embed pull`).
- Check order: parse (400) → model modality support (400) → per-modality validation (400) → per item text cap / allowlist realpath / stat size / duration cap (windowed: window length) → load → embed.
- Caps: file 1 GiB, audio 600 s, video 300 s, text 128000 chars.
- `configHash` = first 16 hex sha256 of canonical JSON `{caps:{audioSeconds,fileBytes,textChars,videoSeconds},model,roots:[sorted realpaths]}` (sort_keys, no spaces, whole floats as ints). Clients recompute it to decide reuse.
- `sidecar.lock` (O_EXCL, stale-PID reap) is the CLIENT's spawn mutex (kb `HttpEmbedder`); the server only refuses to start over a live pid in `sidecar.json` (exit 3).
- Weights only via `pull` (`<home>/hf/hub`, `HF_HOME` overrides). The Ovis repo keeps weights under `model/`; loader selects only `thinker.` tensors.
- `validated.json` `{model:{modality:{validated,checks,at}}}` in `<home>`; read per request; unreadable = nothing validated. Health `validated` echoes it.

| File | Purpose |
|------|---------|
| `.gitignore` | Ignores `__pycache__/`, `.venv*/`, `.pytest_cache/`. |
| `README.md` | Install (uv), commands, security model, tiers, manual-only checks. |
| `bin/pi-omni-embed.mjs` | Bin shim. Finds `uv` on PATH; absent → stderr install step, exit 1, no Python spawned. `--help` static, no uv. Else `uv run --project <pkg> --frozen [--extra deep] python -m omni_embed <args>`; deep extra for serve/pull/validate unless `fake`. `PYTHONPATH=<pkg>/lib`, venv under `<home>/venv[-deep]` via `UV_PROJECT_ENVIRONMENT`. See change: add-omni-embedding-retrieval. |
| `lib/omni_embed/__init__.py` | Package marker. |
| `lib/omni_embed/__main__.py` | `python -m omni_embed` → `cli.main`. |
| `lib/omni_embed/backends/__init__.py` | Package marker. |
| `lib/omni_embed/backends/base.py` | `Item` (resolved batch item; files only via `open()` = server opener), `Backend` protocol (`model,device,dim,modalities,loaded,load(),embed()`). |
| `lib/omni_embed/backends/fake.py` | `FakeBackend`: hash-derived unit vectors, reads ≤64 bytes per file, counts `load_calls`/`forward_calls`, optional `modalities`, `require_weights`. Tests + `serve --backend fake`. |
| `lib/omni_embed/backends/transformers_backend.py` | Real backend. Thinker-only load (key selection from index, bf16, mps→cpu), template via model `chat_template.jinja`, last-token pooling, ffmpeg audio/video decode, pymupdf PDF page. Deep tier, lazy imports, NOT covered by quick tier (manual P3/M1). |
| `lib/omni_embed/cli.py` | argparse: `serve`, `pull`, `validate --suite`, `doctor`, `eval build-srt`. `main(argv)->int`. |
| `lib/omni_embed/config.py` | `Config`, `Caps`, `DEFAULT_MODEL`, `default_data_dir()`, `Config.config_hash()`. Roots real-pathed. |
| `lib/omni_embed/data/template_golden.json` | Pinned renderings of the Ovis `chat_template.jinja` (6 cases). Regenerate only deliberately. Used by `template.conforms` + test E15. |
| `lib/omni_embed/doctor.py` | `run(config)`: python, uv, ffmpeg, ffprobe, weights, validation rows; exit 1 when any missing. |
| `lib/omni_embed/evalsets.py` | `eval build-srt`: `parse_srt`, `build()` → `<home>/eval/<set>.golden.json` `[{q,expect,start,end}]`. `RefusedPath` when output dir sits inside any git checkout (nearest ancestor with `.git`). Logs counts only. |
| `lib/omni_embed/media.py` | `probe_duration` (wav header stdlib, else ffprobe), `MediaError`. |
| `lib/omni_embed/server.py` | `SidecarServer(config, backend, opener, probe)`: start/stop/wait, state file, idle shutdown, `/embed`, `/health`, `RequestError`, `AlreadyRunning`, `pid_alive`. No request logging, no vector persistence. |
| `lib/omni_embed/template.py` | `render_input(template, kind, instruction, items)` (HF Jinja flags; instruction = leading line, queries only; pdf-page → image), `conforms(template)` vs golden. |
| `lib/omni_embed/validation.py` | `ValidatedStore`, `validate()` (template ∧ |bench−reported|≤3 ∧ smoke≥0.90 → per-modality verdict), `SuiteChecks` (Hit@1 + matched>mismatched from a user suite file). |
| `lib/omni_embed/weights.py` | `model_dir`, `require_local` (→ `WeightsMissing` naming `pi-omni-embed pull`), `pull`, `snapshot_download` wrapper, `select_thinker_keys`, `strip_thinker_prefix`, `shards_for`. |
| `package.json` | `@blackbelt-technology/pi-dashboard-omni-embed`, bin `pi-omni-embed`, files ship `bin/ lib/ pyproject.toml uv.lock requirements-*.txt`. |
| `pyproject.toml` | uv project, `package = false`. Quick deps `jinja2==3.1.6`; extra `deep` = torch 2.11 + transformers 5.3.0 + safetensors, hf_hub, numpy, pillow, pymupdf. |
| `requirements-core.txt` | Quick tier exact pins (the `pytest-quick-tier.test.ts` wrapper installs this + pytest via uv). |
| `requirements-deep.txt` | Deep tier, mirrors extra `deep`. Never installed in CI. |
| `src/__tests__/package-wiring.test.ts` | Bin declared + executable, files list, pins match pyproject, deep tier absent from quick, root vitest project + lockfile importer. |
| `src/__tests__/pytest-quick-tier.test.ts` | Pooled pytest wrapper: `it` + `pytestCase` over `tests/` with `requirements-core.txt` (`--no-project`: pyproject/uv.lock untouched); fails on any skip. See change: pool-satellite-ci-jobs (D1). |
| `src/__tests__/shim.test.ts` | #X9: PATH without uv → exit ≠0 + install step + stub python never ran; `--help` without uv; argv passed to uv; deep extra rules. |
| `tests/conftest.py` | `make_server` factory (real loopback sidecar + `FakeBackend`), `Client`, `write_wav`, `home` (isolated `OMNI_EMBED_HOME`), `opens` spy, `model_index` (real Ovis index). |
| `tests/fixtures/chat_template.jinja` | Vendored REAL `model/chat_template.jinja` of ATH-MaaS/Ovis-Omni-Embedding-3B (rev 9726d1ad). |
| `tests/fixtures/model.safetensors.index.json` | Vendored REAL `model/model.safetensors.index.json` (1442 thinker / 293 talker / 808 token2wav keys). |
| `tests/test_eval_build_srt.py` | #E55 refuse inside repo checkout, nothing written; positive control writes golden set. |
| `tests/test_loader.py` | #E14 Thinker-only key selection on real index; #E15 template golden byte-for-byte + hand-pinned literal. |
| `tests/test_sidecar.py` | #E1–E13 contract (auth, state file, allowlist, caps BVA, modality/validation gates, health, absent weights) + idle shutdown + configHash. |
| `tests/test_validate.py` | #E16 verdicts persist across restart + ±3 / 90% boundaries + `SuiteChecks`. |
| `uv.lock` | uv lock incl. deep extra (frozen by the shim; refresh with `uv lock` in this dir). |
| `vitest.config.ts` | Collects `src/**/__tests__/**/*.test.ts`. |
