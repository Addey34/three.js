# Minimal opaque-sort reproduction

Fork-only research example for the secondary observation in [three.js #35819](https://github.com/mrdoob/three.js/issues/35819), reported by Zacsluss.

This uses the public `renderer.setOpaqueSort()` API to compare the two exact comparator bodies on the same Three.js build. It deliberately overrides the default in **both** variants. This is a simplified reproduction of the allocation mechanism, not a replacement for the source-patched engine campaigns.

## Run

From a dedicated checkout of this branch, install the pinned dependencies (`npm ci`) and build once (`npm run build`). Start a loopback-only static server from the repository root, for example `python -m http.server 8080 --bind 127.0.0.1`.

Open separately in the same Chrome version:
- http://127.0.0.1:8080/test/benchmarks/oss-sort-repro.html?mode=baseline&objects=1000&motion=dynamic
- http://127.0.0.1:8080/test/benchmarks/oss-sort-repro.html?mode=candidate&objects=1000&motion=dynamic

Close the other tab between runs, keep the page visible, and wait for READY (120 submitted frames). Optional `objects=3000&motion=static`. The two variants share the same seeded scene and camera path. Frustum culling is disabled deliberately.

## Measure

1. Chrome DevTools > Memory > Allocation sampling. Include allocations collected by both minor and major GC, if the browser exposes those options.
2. Profile the same steady-state workload for approximately 10 seconds per run. Compare baseline and candidate in ABBA order. Record elapsed time and frame count (`window.ossSortRepro.frames`) at the start and end, and normalize estimated allocated bytes by measured frames.
3. Separately record Performance traces with Memory enabled; report main-thread MinorGC and MajorGC counts/durations. Do not mix allocation profiling with CPU timing.
4. Save raw profiles, document browser/GPU/OS, display cadence and other workloads. Check `window.ossSortRepro.error` is null and verify equivalent draw/triangle counts.

Compare the `baselineSort` and `candidateSort` stacks. An absent stack is not proof of zero allocations. No FPS or major-GC improvement is promised. The code creates a synthetic scene and does not measure GPU execution duration.

The reference source revisions are ac926522cc6c56dbf89c9d914791da28367b4b31 and f4210a04afaa36ae22bba2c64fa9fa947d4ed60d. The source-patched engine evidence is in [OSS-SORT-EVIDENCE.md](OSS-SORT-EVIDENCE.md). No upstream submission is authorized by this example.

## Optional correctness-only instrumentation

Add `&verifyOrder=1` to capture the exact submitted mesh index sequence via the public `setRenderObjectFunction()` hook at frame indices 119, 120 and 149. The hook forwards every call to `renderer.renderObject()`. The smoke workflow checks the full ordered arrays, not just counts, and requires every scene mesh exactly once. This is a separate correctness experiment: **do not enable verifyOrder during allocation or timing measurements**, because interception and recording affect runtime behavior. It compares mesh submissions in this simple scene, not all GPU command buffers or all rendering paths.
