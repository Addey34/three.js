# LAB-015 — Custom TSL uniform refresh qualification

Date: 2026-12-08. Status: qualified locally on the measured scope; not submitted upstream.

## Revisions

| Role | Commit |
| --- | --- |
| Upstream baseline | `ac926522cc6c56dbf89c9d914791da28367b4b31` |
| Initial reproduction A | `2c8dd1d25a41893b7ce88bb69650809df3cde12a` |
| Causality B | `7a3e857a09f3b980c1a6c5d2fad07b3da8210a84` |
| C1 conservative position fix | `c98e264a528dbe0ea437f54fd2de8d1be1c66834` |
| C2 reduced binding refresh | `044d106b7e7ad817fd7a62188938171fdfd4ef4c` |
| D2 custom position reduced refresh | `c95dafb06ea0518217c096e32283cc41502826be` |
| E2 compiled uniform classification | `638d4ca8baa226180e5d30db22dccc8b8171d05c` |
| Performance baseline | `28f09a5d3dff39b203cc7d6d4af86108022bcc10` |
| Performance candidate | `59dbd6df181c56bcb9c87103979cbe1d3da49cc1` |
| Permanent tests baseline | `9177a052670d2e9e5f9a055b5627b54da623539b` |
| Clean candidate (fix/tsl-custom-uniform-refresh) | `0536844ea441b9dec0685ffae10c54e4a0994917` |
| Endurance R2 | `f59cf0576935bfb81602db312544a7774e1c7575` |
| Integrated qualified revision | `c4b7e7064f232e6e1707a46d9b053724506a34b6` |

## Problem and causal evidence

Custom material setup methods can introduce compiled object uniforms not exposed as direct material node properties. On the baseline, the observer may select SHARED (skipping nonshared uniform updates) or NONE (skipping callbacks and bindings entirely). In A, hidden vertex uniforms and object callbacks produced 12 incorrect images out of 72 across both backends. B forced FULL only during the intervention; the affected cases recovered, then failed again after restoring natural refresh, without shader recompilation.

C1 forced FULL for custom position setup and corrected 84/84 images, but increased FULL decisions from 44 to 74. C2 restored the original refresh counts and fixed single-object cases, but shared materials still failed through NONE. D2 selected at least SHARED for custom position setup; this corrected shared vertex cases, but E showed the same issue for custom fragment setup. E2 replaces the method-specific heuristic with a post-compilation classification.

## Candidate

- NodeMaterialObserver: identify compiled nonshared UniformNodes not accounted for by existing material-reference or world-matrix tracking, and select at least SHARED for affected draws.
- NodeManager: invoke classification after building the node graph.
- Bindings: in reduced refresh, check object uniform groups for changed values using the existing update path. Shared uniform buffers retain their existing handling.
- Four GPU unit tests (vertex/fragment, WebGPU/WebGL fallback) compare pixels against independent conventional reference scenes for both direct uniform values and object callbacks.

The clean candidate contains only the three motor changes, the test file and its registration. Experimental files and this report are kept on the integrated branch.

## Evidence

Physical NVIDIA WebGPU and WebGL fallback runs; RGBA8 targets; per-channel absolute tolerance 2. Baseline permanent tests: 2056 core passes, 4 expected failing tests (20 failing assertions), 1 existing TODO. Clean candidate: 2060 core and 161 addon passes, zero failures, 1 existing TODO. New tests linted. 

| Campaign | Result |
| --- | --- |
| E2 integrated | 84/84 images, 168/168 object states |
| G2-R2 integrated | 336/336 images, 672/672 object states |
| H combined | 420/420 images, 840/840 object states, 860160 pixels compared |
| G2-R2 resource tracking | 128/128 tracked object uniform buffers released; global uniform buffer count and bytes return to zero in all 56 lifetimes |
| H official suite | 2221 passed, 0 failed, 1 existing TODO |

G2 originally retained reference materials across cycles, resulting in 60 extra tracked uniform buffers per cycle per backend. R2 disposes reference materials before the actual scene and synchronizes after cleanup. With no motor change, the drift disappears. This is engine resource accounting, not direct VRAM measurement.

## Performance (F, single fixed-order A/B)

30 timed frames per case, 8 warmups, 64/512/2048 draws, two backends, three modes; 1080 timed frames total. Original: 30/36 visual checks, candidate 36/36. At 2048 draws, median CPU submission in ms:

| Mode | WebGPU original | WebGPU candidate | WebGL original | WebGL candidate |
| --- | ---: | ---: | ---: | ---: |
| Ordinary | 1.4 | 1.5 | 1.5 | 1.5 |
| Shared uniform | 1.4 | 1.6 | 1.7 | 1.6 |
| Dynamic object uniform | 1.5 | 2.8 | 1.6 | 2.9 |

WebGPU synchronized dynamic median: 5.1 to 8.5 ms. The original dynamic output is incorrect, so this is not a speed comparison of equivalent work. No general performance improvement or statistically established ordinary-scene neutrality is claimed. Synchronization time is not exclusive GPU execution time.

## Reproduction on integrated revision

From a clean checkout of the qualified revision, with dependencies and Puppeteer browser installed:

```sh
npm test
node test/benchmarks/oss-lab-015-uniform-refresh-runner.mjs after
node test/benchmarks/oss-lab-015-uniform-endurance-runner.mjs
```

Expected markers: OSS_LAB015_E2_PASS after and OSS_LAB015_ENDURANCE_R2_PASS. The supplied Windows run reported LAB_015H_ALL_PASS. Pre-existing deprecation warnings, addon resource 404 and Windows process cleanup messages were observed; all gates passed.

## Limitations and review gate

Classification is conservative; integrated complex materials may incur extra refresh work. Dynamic textures, nonshared buffer nodes, broader render-bundle cases, other adapters/drivers and platforms are outside the demonstrated scope. The classification depends on current builder representation and observer tracking; review this contract before any upstream proposal. No upstream submission or maintainer acceptance is claimed. Keep the clean candidate separate and rebase/requalify against the then-current upstream before proposing it.
