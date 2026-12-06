# LAB-007 — Final evidence and review decision (2026-12-06)
Candidate for review: 908ff217fb9119377b3cf0874be6f5142200d4bb (two files only). Engine identical to qualified 5497a90081ebe443080e571e908fd2734837a87d. Original ac926522cc6c56dbf89c9d914791da28367b4b31. Current upstream dev checked at 6ee26cd7974b48312c653304a7df6d34dc2e9081: both affected files have identical blobs to original (BatchedMesh.js 847be3816fd376f86a48c9bcbd4e369fac14be2b, BatchedMesh.tests.js 65cf515181f52deaa188202eea05e59dc776e754). This is a file-level compatibility check, not a full CI run on latest dev.
## Correctness
- [B](https://github.com/Addey34/three.js/actions/runs/47637981064): 216 producer records, 24 pages, 192 image witnesses, lint, official core and addons.
- [C](https://github.com/Addey34/three.js/actions/runs/47638516922): 48 pages, 240 image witnesses, 600 full-buffer readback hashes, indexed/non-indexed and float32 RGB, normalized uint8 RGB/RGBA, uint16 RGB on three renderers.
- [D](https://github.com/Addey34/three.js/actions/runs/47639065316): 54 pages, 3240 samples, 30 cases; all three software adapters. Initial preflight assertion failed in earlier run 47638770384, corrected without changing engine.
- [E](https://github.com/Addey34/three.js/actions/runs/47639295609): 2058 core and 161 addons pass, existing 1 TODO. Original engine with the two new tests: exactly those two tests fail, 2056 pass. ESLint passes.
## Physical campaign
User-provided PowerShell console summary at exact D commit 5d8e1c85357cea823a8e6f6d86430bf1c7f6cd1b, Node v26.14.0, hardware:true, NVIDIA Blackwell nonfallback WebGPU, ANGLE NVIDIA GeForce RTX 5070 Ti (0x00002C05) D3D11 on both WebGL renderers. OSS_LAB007_PERF_PASS, 54 pages, 3240 samples. Console block medians recalculated; full result.json, CDP report, individual samples and exact driver not independently inspected. No new driver claim.
Medians of 3 page medians, CPU mutation + renderer submission, milliseconds, A/B original controls and C candidate:
| Backend | n | matrix-only A/B/C | compact-noop | compact-first | compact-many | compact-pending |
|---|---:|---|---|---|---|---|
| WebGPU | 256 | .20/.20/.25 | .15/.15/.20 | .40/.50/.30 | .30/.40/.30 | .45/.50/.30 |
| WebGPU | 1024 | .30/.30/.30 | .20/.20/.20 | 1.20/1.10/.70 | 1.25/1.35/.90 | 1.40/1.45/.85 |
| WebGL modern | 256 | .15/.20/.20 | .10/.10/.10 | .35/.40/.20 | .30/.30/.20 | .40/.35/.20 |
| WebGL modern | 1024 | .20/.20/.20 | .20/.20/.10 | 1.00/1.10/.40 | 1.05/1.30/.70 | 1.10/.95/.40 |
| WebGL legacy | 256 | .10/.10/.20 | .10/.10/.10 | .10/.10/.10 | .20/.10/.10 | .10/.10/.10 |
| WebGL legacy | 1024 | .20/.10/.20 | .10/.10/.15 | .40/.40/.30 | .60/.80/.70 | .30/.30/.30 |
At n=1024 all 18 paired blocks of three compaction workloads on both modern backends show C lower than both A and B. Legacy mixed; compact-many +.10 vs A and -.10 vs B; controls near timer resolution. No blanket absence of regressions or universal speedup claim. One physical session; synthetic workload uses actual public API, not frequency observed in production. No GPU timestamps or FPS. Software correctness checks and actual write counts separate from timing.
## Review decision
Recommend preparing a narrowly scoped upstream PR for review, not global LAB-006 V3. No upstream submission authorized by this evidence commit. Scope only newly generated vertex ranges inside optimize(), preserving index path, existing pending ranges and version increments. Prior PRs #27981, #32185, #32744, #35583 address related but distinct concerns. No exact duplicate found in limited search. Note public updateRanges metadata changes intentionally; custom overrides/aliased attributes outside tested configurations. Recheck latest dev before opening and run upstream CI after submission. Preserve minimal branch without research files. Full raw local report should be retained for reviewer reproduction.
