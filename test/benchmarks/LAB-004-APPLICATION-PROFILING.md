# LAB-004 — Application profiling protocol

Source inventory: Galaxy 3D main a493561c2f0bb61921c4f43637162de802c4c104, lockfile three@0.176.0, legacy WebGLRenderer. Lab baseline ac926522cc6c56dbf89c9d914791da28367b4b31, common renderer/WebGPURenderer. Do not equate the two backends or recommend migration on this evidence.

## Reuse the existing project tools

- [scripts/measure-perf.mjs](https://github.com/Addey34/galaxy-3d/blob/a493561c2f0bb61921c4f43637162de802c4c104/scripts/measure-perf.mjs): date-fixed scenarios, approach/steady separation, 1280x800, optional CPU throttling, repeat, tier, links and CDP CPU profiles. JSON output contains origin, cpu, results; CPU profile self-time is printed, raw profiles are not saved here. Default origin is public deployment; set explicit local origin for controlled experiments.
- [src/ui/perfProbe.ts](https://github.com/Addey34/galaxy-3d/blob/a493561c2f0bb61921c4f43637162de802c4c104/src/ui/perfProbe.ts): rendered frame intervals p50/p95/max, long tasks, material-reachable assets, renderer info and WebGL ledger. Counters aggregate compositor passes; debug-only. Do not call frame interval GPU duration.
- [src/core/gpuLedger.ts](https://github.com/Addey34/galaxy-3d/blob/a493561c2f0bb61921c4f43637162de802c4c104/src/core/gpuLedger.ts) and gpuLedgerHook: requested WebGL allocation sizes, not physical VRAM, excludes drawing buffer and driver alignment. No evidence that every GL request succeeded from accounting alone.
- [e2e/gpuMemory.spec.ts](https://github.com/Addey34/galaxy-3d/blob/a493561c2f0bb61921c4f43637162de802c4c104/e2e/gpuMemory.spec.ts), renderCost.spec.ts, perf-fps.spec.ts, modelLod.spec.ts: existing guards for budgets, draw workload, liveness floor and download selection. Keep these; don't raise limits without a measured legitimate change.
- [src/core/gpuBudget.ts](https://github.com/Addey34/galaxy-3d/blob/a493561c2f0bb61921c4f43637162de802c4c104/src/core/gpuBudget.ts): historical measured scene budgets, not new performance measurements.

## Gap analysis

Current JSON does not retain raw frames, raw CDP CPU profiles, precise source/build hashes, tier, browser version, retry history or all network conditions. No independently measured GPU timestamp or allocation sampling in this report format. The existing measure-perf retries invalid scenes; preserve failures in future experiments. No evidence of a current regression from static inventory alone.

## Controlled protocol

1. Freeze exact app source, built artifact hash, lockfile, browser version, actual adapter, display size/DPR, tier, fixed date and camera path, network mode, assets/cache state. Keep local runs sequential, no other test jobs competing for GPU. Log all attempted runs.
2. Use existing measure-perf for three or more A/A runs, with explicit local origin, tier, scene, CPU rate and --attempts 1. Independent browser contexts; compare observed dispersion, don't choose fastest trial.
3. For an actual hypothesis, alternate A/B and B/A ordering across independent runs with same fixtures. Record source and build of each. Verify scene readiness and actual asset/render state. Keep approach and steady separate. Measure instrumentation overhead in a separate A/A. Don't infer significance from a small sample.
4. CPU self-time from CDP profile is attribution, not GPU time. Save raw profiles separately when modifying project tooling is authorized. GPU timing only when supported (WebGL disjoint timer query, asynchronously polled, discard disjoint samples); no forced gl.finish in timed render loop. JS heap sampling and GC events in separate runs. Use LAB-003 ownership model but verify legacy WebGL disposal behavior first.
5. Existing JSON auditor validates report shape, counts, ledger arithmetic, known formats, texture reconciliation, renderer consistency, percentile order; reports descriptive min/median/max and A/B changes. Rejects incompatible CPU, scene, adapter, repetitions. It cannot certify matching unseen environment, actual VRAM, significance, or a genuine performance change. Synthetic fixtures only until real reports supplied. No external data upload.

## Suggested first real run (not executed here)

On the project-owned local build, run existing script with --origin http://127.0.0.1:4173 --only overview --tier medium --repeat 3 --attempts 1 --json reports/perf/lab-004-aa.json. Verify actual renderer and local preview identity first. Repeat under the same conditions before choosing a measured bottleneck. Use current project CTO's authorization for any code changes. No app changes or upstream submissions in this lab.

## LAB-003 closure

Strict run 47624990944 on 82fc72dcb56de7a20f6b17ce97107d932c9ea44b: both jobs green, 16 cycles, 48 red pixel witnesses, named position/UV/index allocated, normals not allocated, exact counter restoration in every cycle, zero tracked resources before renderer reset. Software SwiftShader / ANGLE llvmpipe, no unexpected errors/loss. Not physical VRAM measurement and not legacy WebGLRenderer validation.
