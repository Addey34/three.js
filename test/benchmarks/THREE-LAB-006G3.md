# LAB-006G3 — BatchedMesh submission A/A and A/B
G2 run 47635641040 passed 18 pages, 144 post-operation images, all pending counts, bytes and actual writeBuffer call counts. At 1024 geometries, ordered replacement 4096→1027 total calls, compact-first 4092→1026, bytes identical. Software adapter. No source change in G3.
Timing design: actual WebGPURenderer, same material/geometry and target as G2. 64/256/1024 geometry allocations; seven scenarios (matrix-only, ordered/reverse/sparse/shuffled replacement, compact-first/many). Fresh page for original A, original A-repeat B, V3 C, rotated order over 3 repeats. 4 warmups and 12 measured samples per page/case, 2268 samples planned. No queue or method instrumentation in timed window other than baseline method selection once at startup. For compact cases recreate mesh, warm renderer and drain queue outside timed window before each operation. Other cases alternate geometry and reuse buffers. Timings separate CPU mutation, renderer submission, combined submission and elapsed wall time including queue drain. Last frame hashed outside timing; exact same witness required across all 9 pages per size. This is not a GPU timestamp or FPS measurement. G2 separately verifies actual writes.
Raw results, per-page medians, A/A and A/B pairing, GPU identity, browser and source SHA256 retained. No timing threshold and no universal gain claim; short cases may be timer-limited. Hosted software results first, physical repetition only if useful. No upstream submission.
## Local physical run, after hosted qualification
From an existing fork clone (PowerShell):
```powershell
git fetch origin experiment/lab-006-batched-performance
git worktree add --detach ../three-lab006-batched-perf FETCH_HEAD
Set-Location ../three-lab006-batched-perf
npm ci
node -e "require('node:fs').writeFileSync('src/renderers/webgpu/utils/WebGPUAttributeUtils.lab006-baseline.js',require('node:child_process').execFileSync('git',['show','ac926522cc6c56dbf89c9d914791da28367b4b31:src/renderers/webgpu/utils/WebGPUAttributeUtils.js']),{flag:'wx'})"
node test/benchmarks/oss-lab-006-batched-performance-runner.mjs --hardware --expect-vendor=nvidia
```
Use Node 26 (portable version is fine if already available). Output folder creation is exclusive. Verify CDP model and driver; vendor alone does not establish exact GPU. No agent required, no Git push. Results: oss-lab006-batched-performance-results/result.json. Physical execution not performed here.
