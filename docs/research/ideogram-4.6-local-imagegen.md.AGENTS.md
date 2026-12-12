# research/ideogram-4.6-local-imagegen.md — index

Research + feasibility spike + plan (2026-12-11). Ideogram 4.6 open-weight edit + T2I run locally as pluggable image provider beside nano-banana (Gemini default). Mac M-series fp8 viable single-image only (warm 70 s, cold 190 s, 39.6 GB peak); CUDA/ROCm/Windows untested. Plan: `packages/imagegen`, FastAPI resident sidecar on 127.0.0.1, Gemini stays default. No impl. → see `research/ideogram-4.6-local-imagegen.md.AGENTS.md`
