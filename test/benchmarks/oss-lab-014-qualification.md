# LAB-014 — Morph attributes and TSL position-flow qualification

Date: 2026-12-08. Status: qualified on the tested scope; not submitted upstream.

## Revisions

- Upstream baseline: `ac926522cc6c56dbf89c9d914791da28367b4b31`.
- Independent TSL regression baseline: `e364a58cbe2bdac323dbbcc3b5b1f5780b93c15d`.
- Independent TSL candidate: `3a291bf3857cb039bc608caa9ec11a2414442165` (branch `fix/tsl-position-flow-analysis`).
- Independent morph regression baseline: `e9cec1fa77f556050f43efadb7043a58b3dfc438`; formatting-only successor `09260eba62614a0e40db33da4a700d1b24103302`.
- Independent morph candidate: `f8b9bdac21ee44e070314f6cb3950d7d1668adcb` (branch `fix/morph-attributes-without-position`).
- Integrated qualified revision: `1fa68058071f51f6ed642dc72dce1067cd1c3d4e`.

## Defects and minimal changes

1. Morph texture packing iterated over the position morph target even when only normal or color targets existed. Both packers now iterate over the base position attribute count.
2. Classic GLSL morph declarations were guarded only by USE_MORPHTARGETS. The guard now also accepts USE_MORPHNORMALS and USE_MORPHCOLORS.
3. The TSL position stack was analyzed before its consumers. A necessary assignment could be removed from analysis while its dependent normal calculation remained in generated code. The position stack is now analyzed after the shader flows during the analyze stage; setup and generate order are unchanged.

The third defect was reproduced without any morph targets. The original shader omitted the assignment in eight normal-only builds (WGSL and GLSL); the candidate retained it in all sixteen builds, while all sixteen unused assignments remained eliminated. Original images: 8/16 correct, 2048 differing pixels; candidate: 16/16 correct, zero differing pixels.

## Exact engine blobs in the integrated revision

| File | Git blob |
|---|---|
| src/nodes/core/NodeBuilder.js | 6392a0e2285bf84423416eae96533b47fbf8f82b |
| src/nodes/accessors/Morph.js | b2fee2fb4cf55aa92f26060029889b957b521dab |
| src/renderers/webgl/WebGLMorphtargets.js | 0813b7f775cc990c451fda1e7c17022d81e34224 |
| src/renderers/shaders/ShaderChunk/morphtarget_pars_vertex.glsl.js | 47458205e8f0606573c87a5d4b6c6899386d09a3 |

## Physical qualification (user-provided terminal results)

GPU: NVIDIA GeForce RTX 5070 Ti / Blackwell, Windows. Modern WebGPU and WebGL fallback; classic WebGL where applicable.

| Campaign | Qualified revision | Result |
|---|---|---|
| B-R3 | 68f4198e1614bc5909daed94c10993f5542b843e | 24 sessions, 72/72 images |
| C | 2a6ba8273765d5b49e89fd8b353edb63ee507bdc | 90 cases, 540/540 images |
| D | 75dd3d14a0f656ccd0233f88b3aa5c2d15100784 | 90 cases, 540/540 images, 2211840 pixels |
| E | d7b7609f940d7e2c6cd48eefbc3c530019a9e28c | 168/168 frames, 3024/3024 velocity probes |
| F before | 227d9d3582d43f6ec1403728c1d56451b8c1345c | 24 cases, 720 timed frames, 48/48 image checks |
| F after | 13dba65652bf0bd2d4568e7977430db4e7c2be3f | 24 cases, 720 timed frames, 48/48 image checks |
| G1-R3 before | 8ecf16aea164e549b85e492aed82981ee3648a98 | 8/16 images; expected defect |
| G1-R3 after | cff7a8642fedbc1ef8a975e69d534c255c9371c5 | 16/16 images |
| G4 | 67f74e4828ee54ffc42ed8f3ceece81f6deb4685 | 96 lifetimes, 576/576 frames, 2359296 pixels; 192 influence disposals, 96 packed texture counter releases |
| H | 1fa68058071f51f6ed642dc72dce1067cd1c3d4e | 32 sessions, 240/240 frames, 3024/3024 velocity probes, no exceptions |

All listed candidate image checks passed their respective tolerances. The F comparison uses only cases already valid before the compiler fix.

## Permanent regressions

- TSLPositionFlow.tests.js: original 2 failing tests (four failed assertions); candidate 2058 core + 161 addons passed.
- MorphAttributes.tests.js: original 4 failing tests, including packing exceptions and classic shader compilation errors; candidate 2060 core + 161 addons passed. Baseline formatting-only successor was not rerun.
- Integrated H: 2062 core + 161 addons passed, one existing TODO, zero failures and zero reported skips. Engine and test lint passed. The six regression tests are registered in three.source.unit.js.
- Modern normal-only morphs need both fixes; the independent morph branch tests modern color-only and classic normal/color-only cases. This is a known dependency for complete functionality, not a claim that the morph branch alone fixes all cases.

## Reproduction on the integrated revision

Run from the repository root with installed project dependencies:

```sh
npm test
node test/benchmarks/oss-lab-014-morph-attributes-runner.mjs
node test/benchmarks/oss-lab-014-morph-velocity-runner.mjs
node test/benchmarks/oss-lab-014-morph-endurance-runner.mjs
```

H ran the first three commands plus lint for both test files and the entry point; endurance ran on its parent with identical engine blobs.

## Limits and follow-up

- Physical evidence is limited to the tested NVIDIA system and the exercised configurations. Other vendors, operating systems and broader rendering features remain unqualified.
- F used a fixed before/after order. No performance gain is claimed; the steady-state WebGPU medians were unchanged at the reported timer resolution. Times include synchronization, and packed texture sizes are theoretical rather than measured VRAM.
- G4 verifies disposal events, texture counters and correct rendering across repeated lifetimes; it is not proof of absence of all memory leaks.
- RGBA morph color is checked through blended output, not independently through destination alpha.
- E validates signed motion vectors with a fixed camera, not full temporal post-processing effects.
- G1-R1 had a custom material cache collision; R2 exposed stale uniform values in the custom test material. R3 isolates shader compilation with fresh materials and uniforms. The uniform-refresh observation remains separate and is not established as an engine defect.
- The permanent tests follow existing backend availability conventions; zero QUnit skips alone does not establish physical GPU coverage. The separate physical campaigns establish that coverage here.
- Windows cleanup diagnostics and an addon HTTP 404 were observed with successful exit codes; they are not addressed by these changes.
- No new upstream PR is authorized by this report. Rebase, check upstream overlap and rerun relevant tests before any later submission.
