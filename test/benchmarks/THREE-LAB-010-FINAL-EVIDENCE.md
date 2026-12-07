# LAB-010 — Effect input ownership: review evidence

## Scope and verdict

Review candidate: 244d58e0ccd110fe739096b73460fc234dbe196a; clean parent ac926522cc6c56dbf89c9d914791da28367b4b31.
Status: functional evidence established for ten helper factories, pending final review and upstream decision. No upstream submission is authorized by this record.

The helper-created RTT is disposed with its effect. Caller-supplied RTTs, textures, and passes are not disposed by their consumers. This is not a general graph ownership or reference counting solution. Explicit sharing of the internal helper-owned RTT, renderer/platform diversity, long-running production sessions, and arbitrary graph mutations remain outside the qualified scope.

## Local results reported on 2026-12-07

Physical NVIDIA Blackwell / RTX 5070 Ti; WebGPU non-fallback and modern WebGL via ANGLE D3D11. Results are reported local logs, not CI attestations.

- d6ae662ec94b8e02fd0e5890945092caafc9a048: 48 pages, 144 cycles, 36 peer renders, 18 implicit releases, 54 borrowed cycles.
- 75f3d052c684560addeb6bc6926d6e9f71011cf9: 24 pages, 72 cycles, 216 renders, 24 unrendered disposals, 72 second disposals. Earlier resize harness stalled; the replacement advances frames explicitly.
- 2dd0062a2f9a6bbacbbe20008d2e3447739dbe99: 34/48 differential pairs passed. All 32 pairs for AfterImage, RGBShift, Sharpen, and Sobel passed. Two bilateral pass pairs passed, but the six other bilateral pairs and eight chromatic pairs failed; these are not counted as ownership qualification.
- 84f5619b53b325b68c16e9c639d9c207a04118d5: 48 pages, 24/24 pairs, 144 cycles, 36 peer renders, 18 implicit releases. FSR1, Lensflare, and DepthOfField full-image maximum difference zero within each backend.
- Minimal review candidate npm test: lint core passed, 2056 core + 191 addon tests passed, zero failures, one existing TODO.
- d7f48c8c07a12bab4c70b011e11f8497c17010ba: test-only negative control, 181 addon passes, precisely ten expected failures on helper-owned render target disposal, exit 1. Candidate restored afterward.

In the exercised implicit cases, renderer counters after each cycle are 5,7,9 textures on original code versus 3,3,3 on corrected code. For the first three effects, tracked bytes after cycle three are 53248 versus 16384; this is engine accounting, not an external VRAM measurement. All owner cleanup counters return to zero in those campaigns.

## Exact file identity

The ten review-candidate effect files were compared by Git blob SHA against their corresponding successful campaign sources:

| Effect | Blob SHA |
|---|---|
| SMAANode | bf9a3aa47b08db2cb85ae9098efd997f69cf08dd |
| FXAANode | b3e5007e46e3800a09100b5bb9a295caa95629f7 |
| GaussianBlurNode | ff98d5decf7f6960e7b00169e6761d8eb72f1d40 |
| AfterImageNode | 22c60d6f2bc35cf430f18ab88ff9a8a1f2f754aa |
| RGBShiftNode | 347d32b869e7f81f877713ab2478d0fe460e6680 |
| SharpenNode | 4f385c31f53626675d76661da58a5216150f77a9 |
| SobelOperatorNode | d9e19d27eb5eaec4f06c857df77c212a5481940b |
| FSR1Node | 3f4f04f57388a6e0e4e9e9ae7ad0673f582554f0 |
| LensflareNode | c768c34b6b28f6625ba5659849480c27872712e5 |
| DepthOfFieldNode | 3dd048dc59c4831aca4eab67494e581bc7cdfaaa |

File identity is not a claim that the complete combined review tree has been rerun on both physical backends. Permanent addon tests cover ownership events without requiring GPU rendering.

## Separate work

- Chromatic center correction b2bd0da4f19816deb51f497c07ccc88a5617ad61. Campaign 33525fefc5fc4e894e264ecd86be019ec0fc6f55: 56 pages, 24/24 pairs, 168 cycles, 42 peer renders; default/null center compared against original explicit center. The center-only correction retains the leak; ownership is a separate change.
- Bilateral immutable input correction 39fce3bd6e9af0115f27bf5b40800a5d0af8993a. Campaign 9dca92247d238f13017280974c7e550633cec6d5: 18 pages, 8/8 pairs, 54 cycles, 12 peer renders, 6 implicit releases, full-image max difference zero between render-only and combined. Original failing implicit cases were not a valid rendering oracle; do not claim independent reference convolution correctness. Shared context and additional material cost still require review.
- Neither correction is included in the ten-effect minimal candidate.

No performance/FPS improvement is claimed. Explicit addon lint and current upstream compatibility still need verification before submission.
