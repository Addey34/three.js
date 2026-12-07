# LAB-013 — Instancing, morphing and indirect drawing

Status: QUALIFIED_IN_TESTED_SCOPE (2026-12-07).

## References

- Original engine: `ac926522cc6c56dbf89c9d914791da28367b4b31`.
- Integrated engine and test revision: `9519495e12faaf13d8ef2149079bff3f3159518c`.
- InstancedMesh blob: `46471f0d32c57d9192ba8a59edffdf53d054f746`.
- Renderer blob: `e11ad35dbed41cb1c17226dad52a1c1b482390ab`.
- Physical adapter: NVIDIA GeForce RTX 5070 Ti / Blackwell, Windows, Chromium/Puppeteer.

## Independent review candidates

| Branch | Qualified revision | Engine change | Permanent tests |
|---|---|---|---|
| fix/instanced-morph-capacity | 92b573f6784006b426be25c86301a6552ee776d7 | Allocate morph texture using instance capacity rather than active count | 1 |
| fix/instanced-morph-raycast | 3ef5b7ca53c983151b1e8c7d6feb8708ac20d6db | Load per-instance morph influences before raycasting | 1 |
| fix/indirect-draw-attribute-refresh | 1c670707b2dba2dadd08b79204f4e58ec425ad45 | Refresh indirect attributes in direct and cached-bundle paths | 2 |

These branches remain independent, based on the original engine. No upstream submission is implied by this record.

## Evidence

- A/B: capacity defect reproduced in 6 cold-allocation scenarios, with 12 RangeErrors; candidate 30/30 CPU cases, 120/120 writes and 120/120 final reads.
- B: 24/24 physical sessions, 144/144 images, 1152 sampled pixels across native WebGPU, WebGL fallback and classic WebGL.
- C: 12/12 bounds diagnostics. Explicit recomputation restores valid bounds after active-count and transform changes; no automatic invalidation change.
- D: original raycast 24 mismatches in 81 checks; corrected 270/270 checks. Extended transformed cases: 120/324 baseline mismatches, 0/324 candidate. Permanent differential proof passed. At 8192 instances the measured two-target median was 0.38324 ms original versus 0.44713 ms corrected; the workloads differ in correctness and hit counts.
- E: original indirect rendering 44/72 conformant images and 12 exceptions; corrected 72/72 images and 72/72 GPU data checks. Cached-bundle extension: 124/144 to 144/144 images, 136/136 data checks, 16/16 recreations, cached bundle recording sequence preserved. Two permanent tests failed on the four intended baseline assertions and passed 6/6 assertions on candidate.
- F: 12/12 sessions, 108/108 checks, 3096576 pixels, 1440 timed frames; no failures. At 65536 instances with full visibility, median CPU submission 0.83125 ms (CPU selection) versus 0.10000 ms (GPU selection); synchronized completion 1.18750 versus 0.51875 ms. These timings are specific to the tested implementations and adapter, not exclusive GPU timings.
- G: 12/12 sessions, 96/96 clean lifetimes, 576/576 frames, 20054016 pixels, 384 indirect frames, 32 bundle recordings, failures=[].
- H: joint render/raycast runner passed (24 sessions, 144 frames, 1152 pixel probes and 1152 ray checks required by its gate). Integrated endurance capture explicitly reports revision above, 12/12 sessions, 96/96 clean lifetimes, 576/576 frames, 20054016 pixels, 384 indirect frames, 32 bundle recordings, failures=[].
- H: lint and official tests passed: 2060 core + 161 addons, 1 pre-existing TODO, 0 skips reported, 0 failed tests. Final marker: LAB_013H_ALL_PASS.

The final pasted log begins mid-way through the morph JSON; its runner PASS marker establishes the gated result, not a complete independently retained raw morph capture in this document. The endurance JSON and test totals are present. The original local JSON artifacts remain the detailed evidence, not embedded here. Known 404 and Windows process-cleanup messages were present despite passing gates.

## Reproduction at the pinned integrated revision

```powershell
cd "D:\Dev\_wt\three-lab008-msaa"
git switch --detach 9519495e12faaf13d8ef2149079bff3f3159518c
node test/benchmarks/oss-lab-013-morph-render-runner.mjs
node test/benchmarks/oss-lab-013-spatial-compaction-runner.mjs
npm.cmd test
```

Check exit codes individually. Results are written to oss-lab013-integrated-morph-results/result.json and oss-lab013-integrated-endurance-results/result.json.

## Scope limits

Physical evidence is limited to the tested NVIDIA adapter and software stack. Memory counters and tracked references do not measure physical VRAM. Raycasting uses explicitly maintained bounds; arbitrary out-of-range morph weights and every geometry/material combination are not qualified. Bundle command replacement was tested with explicit invalidation; static bundle and unannounced replacement cases are not claimed. Spatial compaction uses a deterministic orthographic selection, not a general 3D frustum or production scene benchmark. Small timing differences require repeat measurements under controlled load. Rebase and upstream overlap checks are required before any proposed submission.
