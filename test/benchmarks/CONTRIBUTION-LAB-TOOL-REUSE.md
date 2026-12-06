# Tool reuse decisions — 2026-12-06

Fork-only engineering record, not an upstream proposal. Prefer existing upstream infrastructure and small adapters over another general-purpose test framework.

| Tool | Decision | Reason |
|---|---|---|
| Three.js QUnit, ESLint, Puppeteer E2E, Rollup | Reuse by default | Already integrated upstream. |
| [Chrome DevTools Protocol](https://chromedevtools.github.io/devtools-protocol/tot/HeapProfiler/) | Reuse directly | Native sampled allocation/GC evidence; retain custom scenario metadata and evidence validation. |
| [Playwright](https://playwright.dev/) | Reuse in isolated lab | Three JavaScript engines; already exercised in V6. |
| [fast-check](https://fast-check.dev/docs/introduction/) | Evaluate for new complex properties | Seeded generation and counterexample shrinking; our current numeric differential is already small. |
| [Tinybench](https://github.com/tinylibs/tinybench) | Evaluate for new isolated hot paths | Generic timing, not a full scene/GC profiler. Preserve controlled paired comparisons. |
| [Perfetto](https://perfetto.dev/docs/getting-started/other-formats) | Optional trace cross-check | Chrome JSON import and SQL analysis; do not write another generic trace engine. |
| [pixelmatch](https://github.com/mapbox/pixelmatch) | Evaluate when tolerant image diff is needed | Use existing upstream screenshot checks first. Exact same-run comparison suffices for current static reproduction. |
| [StrykerJS](https://stryker-mutator.io/docs/stryker-js/introduction/) | Defer | Useful on broader JS modules; QUnit/browser integration and run cost need evaluation. Five targeted mutations already cover current comparator. |
| [three-visual-testing](https://github.com/satelllte/three-visual-testing) | Reference | Public Playwright WebGL/WebGPU screenshot example; OS-specific differences are explicitly documented. |
| [webgpu-webgl-benchmarks](https://github.com/endel/webgpu-webgl-benchmarks) | Reference | Existing cross-engine/framework workloads; adapt a relevant workload only after license and dependency review. |
| [three-runtime-benchmarks](https://github.com/SamG-Coder/three-runtime-benchmarks) | Reference | Existing shared scene benchmark suite; not directly equivalent to our source-pinned sort experiment. |
| [vitest-gpu](https://vitest-gpu.ben3d.ca/) | Explore only for a demonstrated coverage gap | Native GPU testing is interesting; avoid introducing a second upstream test runner now. |

No new external package is added in this step. Do not copy external code without checking its exact revision, license and attribution.

## Actual CI findings

Minimal same-build reproduction run [47610621124](https://github.com/Addey34/three.js/actions/runs/47610621124): four WebGPU configurations reached READY, each with 1001 draws / 12001 triangles; static screenshots matched; no recorded reproduction error. Overall workflow failed on nested-array ESLint spacing in optional QUnit test. Fixed in fork-only commit 83c8c40b6501eb73e0439766f1d8fcf1c4c33138; rerun the smoke/lint workflow at the corrected test SHA. Do not treat the first workflow as wholly green.

Upstream [#33559](https://github.com/mrdoob/three.js/issues/33559) is still open. At pinned baseline ac926522cc6c56dbf89c9d914791da28367b4b31, E2E checkFile's WebGPU Device Lost handler restarts browser without the same explicit retry/failure accounting used for black screenshots/timeouts. This is a credible coverage limitation, not a newly reproduced incident. Original candidate CI logs (five shards) report 570 passing screenshots; no explicit WebGPU Device Lost message found. One black screenshot retry in webgpu_animation_retargeting_readyplayer subsequently passed with 0.0% diff. Record the retry rather than calling the campaign retry-free. Do not claim all native backend paths are independently proven by this CI.

## Next steps

Qualify the corrected exact PR head and focused lint. Use upstream tests rather than duplicate all of them. For the next investigation, inspect the existing #33559 discussion and reproduction before doing work; do not submit unsolicited changes to the test harness or mix this issue with opaque sorting. Add custom tools only for source-pinned A/B orchestration, scenario-specific invariants, evidence audit and reproducibility where existing tools do not supply them.

## Existing work decision: #33559

Reviewed all 19 issue comments and related pull requests. [#34548](https://github.com/mrdoob/three.js/pull/34548) was closed without merge on October 15, 2026; maintainers requested concision and suggested an internal follow-up. [#33650](https://github.com/mrdoob/three.js/pull/33650), [#34225](https://github.com/mrdoob/three.js/pull/34225), and [#35841](https://github.com/mrdoob/three.js/pull/35841) were merged. The reporter's existing [deterministic reproduction](https://github.com/unlikelyzero/three.js/tree/repro-33559) and prior fix mean that writing the same device-loss retry patch would duplicate work. Do not reopen or duplicate it without maintainer interest. Use this research as a qualification lesson: verify actual adapter metadata, do not assume the requested ICD is selected, record per-example outcomes and retries. No code copied from external contributors. See evidence report for the historical Linux provenance correction.
