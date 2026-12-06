# Opaque render sorting — experimental evidence

Status: fork-only, candidate selected, contributor review required. 2026-12-06.

## Scope and credit

This experiment investigates the secondary opaque-sort allocation observation in [three.js #35819](https://github.com/mrdoob/three.js/issues/35819). Credit [Zacsluss](https://github.com/Zacsluss), the issue author, for identifying the fractional comparator return as a source of temporary V8 allocations. The main lights cache-key problem is outside scope; this change does not close that issue.

Baseline: `ac926522cc6c56dbf89c9d914791da28367b4b31`
Candidate: `f4210a04afaa36ae22bba2c64fa9fa947d4ed60d`
Change: `src/renderers/common/RenderList.js`, one line in the default opaque comparator.

```diff
- return a.z - b.z;
+ return a.z < b.z ? - 1 : a.z > b.z ? 1 : a.z - b.z;
```

For numeric depths, this preserves comparison sign, including equal-depth ID tie breaking and the original unordered NaN result. It does not preserve the magnitude of the comparator return, which Array.sort does not require. Transparent and user-supplied comparators are unchanged.

## Measurements

Allocation sampling includes objects collected by minor and major GC. Timing and allocation profiling run in separate phases. Values below are medians of run-level estimated bytes per frame, decimal kB; counts are summed across matched frame counts. Not retained heap size, exact allocation accounting, or GPU memory.

| Environment / workload | Original kB/frame | Candidate kB/frame | Minor GC original / candidate |
|---|---:|---:|---:|
| Linux software WebGPU V4, 100 dynamic | 36.78 | 30.61 | 9 / 6 |
| Linux software WebGPU V4, 1000 dynamic | 288.89 | 182.08 | 30 / 20 |
| Linux software WebGPU V4, 3000 static | 939.35 | 567.23 | 32 / 20 |
| Linux software WebGPU V5, 3000 static | 938.13 | 566.45 | 48 / 28 |
| Linux software WebGPU V5, 3000 dynamic | 944.76 | 571.93 | 48 / 29 |
| Windows native WebGPU, 1000 dynamic | 294.42 | 193.09 | 51 / 32 |
| Windows native WebGPU, 3000 static | 934.51 | 564.52 | 79 / 45 |
| Windows native WebGPU, 3000 dynamic | 933.56 | 565.26 | 78 / 47 |

Windows: Chrome 158, NVIDIA Blackwell / RTX 5070 Ti, two runs per variant per scene, 600 timing frames and 600 profiled frames per run. Adapter metadata was consistent. The machine was concurrently in use; workload interference was not controlled. Total minor GC count 208 -> 124; major GC 0 -> 0. All six adjacent A/B pairs reduced sampled allocation totals and minor GC counts; four of six improved median CPU submission. Do not claim guaranteed CPU speedup, FPS increase or major GC improvement.

Windows sampled sort allocation: 112.01 -> 10.39 kB/frame (1000 dynamic), 393.51 -> 25.32 (3000 static), 396.74 -> 27.80 (3000 dynamic). Attribution is subject to JIT inlining and sampling noise.

V3 found 102 -> 66 minor GCs, but CPU median increased 1.60 -> 1.65 ms. V4 large static CPU median increased 12.125 -> 13.35 ms; V5 did not reproduce that slowdown. Reordered alternative had similar allocation savings, but worse animated-scene P95 in V5; retain the minimal initial candidate. CPU measurements remain mixed.

## Verification and reproduction

- [Official fork CI](https://github.com/Addey34/three.js/actions/runs/47604523063): successful at candidate SHA; 2056 unit tests, 161 addon tests and 570 example screenshot checks reported.
- [V3 scene campaign](https://github.com/Addey34/three.js/actions/runs/47605942907)
- [V4 allocation campaign](https://github.com/Addey34/three.js/actions/runs/47606641626), script revision `2f65fd4b78a50612a01e169c4d214471ffba9e0b`
- [V5 variant campaign](https://github.com/Addey34/three.js/actions/runs/47607236367), script revision `59a9599989d868479fc47bac23973e1b2b98f742`
- [V6 cross-engine campaign](https://github.com/Addey34/three.js/actions/runs/47607432563): Chromium, Firefox and WebKit on Linux, 600000 numeric comparisons and 4608 list comparisons, no reported differences. This is not full WebGPU rendering validation on Firefox/Safari.
- [Native GPU instructions](OSS-SORT-HARDWARE.md), executed script revision `56202abbee1f3de962cb55cf72c93d0c5ce0ca62`.

Historical ad hoc Python recalculation on 2026-12-06 (866 counted assertions in that version of the procedure; superseded by the versioned audit described below). Checked trace markers/thread, GC event counts/durations, per-run medians/P95, sampled profile aggregates, sample node IDs, group summaries. Archive CRC checks passed. This is a separate implementation of the arithmetic checks, not independent human review.

Archive SHA-256:
- V4: `c091b70b9792da8be67892f404a1f51f43e9344df2ad25daf036fb577d791eba`
- V5: `e2a20e0167ecce149b6e3dee8013f8278cefffe957d7fd11a24fac1995e9f558`
- Hardware: `ef43a8fc7d4c07be12b03fa940572ff7109f7847f0c0facc11a2082b03dc1c40`

The GitHub artifacts have limited retention. This report preserves aggregate results and provenance, not raw traces. The local hardware archive is kept separate and not published here.

## Publication boundary

The fork-only draft [PR #1](https://github.com/Addey34/three.js/pull/1) remains unchanged. Upstream dev was verified at the baseline SHA on 2026-12-06; targeted searches for open PRs mentioning painterSortStable or 35819 found no matches, not proof of no competing work. Recheck before any submission.

The contribution should be narrowly scoped, explicitly credit the reporter, disclose mixed CPU results, link a reproducible experiment, and be personally understood, reviewed and tested by the contributor in accordance with the upstream AI policy. No automated upstream posting or merging.

## Pre-submission adversarial review (2026-12-06)

- A historical expanded Python procedure counted 884 assertions and verified 969152 heap sample node references; the current versioned audit supersedes that count. All three archive SHA-256 values match those recorded above. The observed hardware paired allocation reductions are 33.93%, 34.90%, 39.59%, 39.59%, 39.61%, and 39.29%; two of six paired CPU medians increased. These checks are a second calculation method, not independent human validation. Assertion counts vary with the particular audit procedure and are not a measure of correctness by themselves.
- Native runs were not fixed at 60 fps; each 600-frame timing run took roughly 3.9–4.2 seconds. Avoid a 60 Hz extrapolation presented as an observed hardware rate. Other workloads were running on the contributor's machine. The scenes are synthetic, use a single opaque material, disable frustum culling, and do not establish improvement in every application. No GPU execution time is measured; only CPU submission and elapsed frame intervals.
- V8 profiles estimate allocation volume, not exact allocated bytes. The function attribution is based on stack names and bundle URLs; line/column positions are not required to match and are not an attribution criterion. Inlining and sampling can hide individual allocations. No major-GC improvement can be inferred.
- The original code modification adds 21 minified bytes / 11 gzip bytes to the WebGPU bundle per the fork Read size job; core/WebGL bundle size unchanged.
- Optional permanent QUnit coverage is isolated in [fork draft #2](https://github.com/Addey34/three.js/pull/2) at `3832e29b0bb5df390cb2fad060d773d23a350bac`. Seven assertions passed on baseline and candidate in an isolated JS assertion harness; five deliberate source mutations were detected. Official QUnit/CI results are pending. It adds 80 test lines and one import; decide whether this scope is proportionate before proposing it upstream. Fork draft #1 remains the one-line candidate. No upstream submission.
- [Maintainer comment](https://github.com/mrdoob/three.js/issues/35819#issuecomment-7411429949) requests major-GC traces in the discussion of the lights cache. Do not imply that this experiment satisfies that separate request or resolves the primary issue. A concise reproduction and raw evidence appropriate for public sharing are still to be prepared; do not upload the hardware archive without reviewing privacy and user approval.
- Final gates: official CI of whichever exact head is selected, focused test lint, concise reproduction, source/benchmark review, check upstream for changes and competing work, contributor's personal understanding/testing/review, explicit publication approval. No claim of exhaustive absence of bugs.

## Linux backend provenance correction (2026-12-06)

[Existing investigation by unlikelyzero](https://github.com/mrdoob/three.js/issues/33559#issuecomment-5654272702) reported that the requested Mesa Lavapipe ICD path can be missing on ubuntu-latest and that Chromium can use SwiftShader. V2–V5 required an initialized WebGPU backend and used a Vulkan ICD environment override but did not record the actual GPUDevice adapterInfo. Therefore the exact adapter for those historical runs is **unverified**; describe them as Linux hosted WebGPU, not proven Lavapipe. This does not invalidate observed JS allocation/GC differences within those campaigns, but reduces backend-specific provenance. The native Windows archive explicitly recorded vendor nvidia, architecture blackwell, isFallbackAdapter false, and the system GPU list included RTX 5070 Ti; no change to that evidence. The minimal reproduction now records actual device adapter metadata and the CI probe reports the requested ICD's existence. A later probe cannot retroactively identify earlier runs.

Corrected optional QUnit head `83c8c40b6501eb73e0439766f1d8fcf1c4c33138`: [focused lint and reproduction](https://github.com/Addey34/three.js/actions/runs/47610917918) succeeded; four real WebGPU configurations, same counts and matching static screenshot. Official core/addon unit job reported 2058/161 passes, zero failures; final E2E status still pending at review time.

## Verified behavioral reproduction and manifest audit

[Adapter provenance run](https://github.com/Addey34/three.js/actions/runs/47611303315) and [submission order run](https://github.com/Addey34/three.js/actions/runs/47611495257) succeeded. Requested lvp_icd.x86_64.json did not exist; lvp_icd.json was present, actual device was google/swiftshader with isFallbackAdapter true in all four configurations. This confirms current environment, not historical adapter identity. Six exact mesh submission sequences (6000 positions) matched using setOpaqueSort on the same build. Static canvas screenshot matched. The capture hook was enabled only for correctness, not performance. See [manifest audit](evidence-audit/README.md) for additional archive completeness checks. No change to either candidate PR.

## Transverse review re-audit (2026-12-06)

Re-executed the existing local audit_manifest.py and audit_allocations.py on all three original archives. Manifest checks: 44 runs, 94 evidence files, 14880 frames per phase across both variants and experiments (29760 across two phases); recorded adapter identity absent for V4/V5, NVIDIA Blackwell nonfallback for Windows. Arithmetic script without optional --sha256 argument: 406 + 489 + 363 = 1258 checks; manifest separately verifies all SHA256 hashes (adding the optional SHA256 check to each arithmetic run would count 1261). Total heap sample references 969152. All six script invocations returned PASS. Counts are procedure-specific, not independent human review. Hardware raw summary recomputed: 208 to 124 minor collections, 68.691 to 41.271 ms total minor collection duration across 3600 timing frames per variant; zero major collections in both. No claim about major GC, universal FPS, or primary lights-cache issue. The earlier line/column attribution wording has been corrected in place.
