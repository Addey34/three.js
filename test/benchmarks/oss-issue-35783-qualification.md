# Issue #35783 — Stored multisampled color texture reads

Date: 2026-12-08. Status: locally qualified prototype for stored, unresolved 2D color attachments; not submitted upstream.

Request: https://github.com/mrdoob/three.js/issues/35783

The issue proposes binding the multisampled color texture directly when resolveColorBuffer is false, reading it with textureLoad and optionally exposing textureNumSamples (or passing a known sample count as a uniform). A WebGL fallback resolve is also suggested. This prototype addresses the native WebGPU allocation and per-sample load path only.

## Revisions and reproduction

All revisions are in Addey34/three.js.

| Campaign | Revision |
| --- | --- |
| Upstream reference | `ac926522cc6c56dbf89c9d914791da28367b4b31` |
| A: unmodified engine reproduction | `53781d34b0bafff24ac521d2e5e0999cd6fffafb` |
| B: first candidate | `ae51c2bfe89f4b6033ef454dbe351a3f13d2ee58` |
| C: lifecycle and dynamic sample index | `7494418f1f02251e7900cd3baea3379cc6f01756` |
| D: MRT and depth | `f23a11dac5b4911413e157e6cfc199cce84b645d` |
| E: negative unit-test run | `f8e77830711ebbbf85ac4d28668838e5372c2faa` |
| E-R2: formatting-only baseline successor | `97adf8df19aa02e5b35c027a2550a3c1721703de` |
| E-R2: clean qualified candidate | `0616df5bdcbaaaaaf6e8dd7dd5dcb8f6507feae3` |

Clean branch: fix/webgpu-unresolved-color-samples. The engine change is +9/-1 in src/renderers/webgpu/utils/WebGPUUtils.js, blob c4408d51baaba157abdedefac3ba245da0f87901. The test file is identical in the two E-R2 branches (blob 6353ed1a97b3c7d1cadc7a33d31bba608c0aef65). The negative run preceded the whitespace-only correction; it was not repeated after that correction.

For each A-D revision, with npm dependencies and the Puppeteer browser available:

```sh
node test/benchmarks/oss-issue-35783-samples-runner.mjs
```

The runner records structured results, verifies the physical NVIDIA adapter and actual backend, and requires campaign-specific assertions. Check out the exact revision corresponding to each campaign; later campaigns replace the earlier benchmark in their own branch.

For the clean candidate:

```sh
npx eslint test/unit/src/nodes/tsl/TSLMultisampledColor.tests.js test/unit/three.source.unit.js
npm test
```

## Evidence

Physical NVIDIA WebGPU and WebGL fallback; RGB probes with tolerance 2/255. The native reference uses raw WebGPU textureLoad on the actual multisampled attachment.

- A: 8 scenarios, 14 reads; 12 correct, 2 expected failures. RGBA8 and RGBA16F native partial-coverage pixel [0,0,1,0]; TSL returned [0,0,0,0] on unresolved targets. The ordinary resolved target returned 64/255 for native average 0.25.
- B: 8 scenarios, 14/14 reads. Both formats expose the four-sample primary texture and the shader declares texture_multisampled_2d. Ordinary resolved and single-sample controls remain correct.
- C: 17 scenarios, 41/41 reads. Dynamic sample index, same-mode repeat, resize, and mode changes after explicit dispose and new reader material. Repeated unchanged target retains its allocation; resizing reallocates; one captured shader build per reader lifetime. All three cleanup records have no tracked target, texture or backend data remaining.
- D: 16 scenarios, 102/102 reads. Two RGBA8 attachments or RGBA8 plus RGBA16F, with or without depth. Independent and combined color reads, plus native depth coverage controls. All 16 cleanup records have zero remaining tracked objects.
- E: 2 new QUnit tests failed on the original engine, with 4 expected failing assertions: unresolved x=2 and x=8 for both formats. E-R2 candidate: 2058 core and 161 addon passes (2219 total), no failures, one existing TODO; test lint and core lint pass. The test checks a nonzero shader canary, valid depth values, geometry coverage, and color agreement with depth for resolved and unresolved reads. No fixed GPU-specific sample ordering is required.

The 157/157 reads in B-D are cumulative across campaigns, not independent exhaustive coverage. The strict physical runs reported no GPU validation or WebGL errors. Official runs showed existing Windows cleanup/deprecation and addon resource 404 messages without failing the gates.

## Proposed usage

```js
const target = new THREE.RenderTarget( width, height, {
    type: THREE.HalfFloatType,
    samples: 4,
    resolveColorBuffer: false,
    storeMultisampledColorBuffer: true
} );

// Native WebGPU only; after rendering to the target.
// Use a known sample count and valid integer coordinates/index.
const value = textureLoad( target.texture, pixelCoord, sampleIndex );
```

The candidate uses the existing WGSL and binding paths. For the targeted allocation it suppresses the unused single-sample color texture. Nominal color attachment texel storage changes from 5 to 4 samples per pixel (20% reduction in that specific allocation), not a measured total VRAM or performance improvement.

## Review and limitations

- Scope: stored, unresolved, non-mipmapped, ordinary 2D color render targets. XR, external, array, cube and 3D textures remain outside the direct allocation path.
- Tested color formats: RGBA8 and RGBA16F, with and without MRT and depth. Other color formats, compatibility-mode implementations, other GPUs and platforms are unqualified.
- WebGL fallback controls used single-sample and normally resolved targets only. The original WebGL fallback code suppresses color blitting when resolveColorBuffer is false. This candidate does not change it; it does not provide an automatic resolved fallback or warning for that configuration.
- No new textureNumSamples TSL API is included. Known sample counts can be supplied by the caller; a dynamic query is an independent API decision.
- Configuration changes in C were tested after explicit target disposal and new reader materials. Hot changes without invalidation, shader/cache-key interaction and render-pass descriptor invalidation remain unqualified. Do not claim transparent hot switching.
- CPU readback from a multisampled texture, texture copies, other sampling methods, and custom HDR tone-weighted resolve integration are not demonstrated by the individual-load probes. The full pipeline contract needs review.
- This is a scoped prototype, not a claim that the entire issue is resolved or accepted. Before a PR, verify current upstream and overlapping work, agree on the backend/API contract, and requalify the rebased change. No issue comment, PR or upstream write has been made.
