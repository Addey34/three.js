# LAB-010 final evidence — post-processing ownership and rendering

Status: INTEGRATION_PASS; three separate review candidates retained. Research branch only, not a combined upstream submission.

## Final integrated tree

- Qualified commit: 11960dfe59fecd3fac578648499c95f58fc8d9ea
- Tree: 1dbf5f9d822bc17850e8087b3c8e5910f9018e2e
- Evidence: user-supplied Windows PowerShell transcript, 2026-12-07.
- Changed JavaScript ESLint: passed.
- npm test: lint-core passed; 2056 core assertions/tests passed, one existing TODO; 202 addon tests passed; zero reported failures or skips. Marker LAB_010J_ALL_PASS.
- GPU QUnit tests may implement a passing assertion on unavailable backends; TAP skip counts do not independently prove a physical GPU run. Separate physical witnesses below establish the tested hardware paths.
- Existing warnings (deprecated APIs, addon 404, Windows process cleanup) remain visible; no claim of warning-free execution.

## Independently reviewable changes

| Scope | Candidate | Negative control | Candidate qualification |
|---|---|---|---|
| Ownership of implicit intermediate RTTs (10 effects) | 244d58e0ccd110fe739096b73460fc234dbe196a | d7f48c8c07a12bab4c70b011e11f8497c17010ba: 181 pass, 10 fail | 191 addon pass, zero fail; changed JS lint pass |
| Chromatic default/null center | 97a4dc15576ea691d69db40b0abfa928583157ce | bbe15af1fffbe410236ec7bd1c3dd80510d17eeb: 162 pass, 2 fail | 164 addon pass, zero fail; changed JS lint pass |
| Bilateral immutable input | 3913e916db4976fed0ca5eaef0c77493affc96f8 | 7d73dcdc988f1fc7ae7f0473bb85715e4370f2a0: 161 pass, 2 fail | 163 addon pass, zero fail; changed JS lint pass |

The chromatic negative-control reporter itself threw while formatting a null failure message, after printing the correct failure totals. The separate physical diagnostic reproduces the null center error. Bilateral negative-control parsing initially missed ANSI-colored TAP lines; the retained log was normalized without rerunning the negative case. Both named backend failures and the horizontal edge values 0/255 were recovered.

## Physical qualification

Hardware: NVIDIA Blackwell WebGPU non-fallback adapter; modern WebGL via ANGLE NVIDIA RTX 5070 Ti D3D11, as reported by harnesses.

- Ownership first three effects: d6ae662ec94b8e02fd0e5890945092caafc9a048, 48 pages, 144 cycles, 36 peer renders, 18 implicit releases, 54 borrowed cycles.
- Resize: 75f3d052c684560addeb6bc6926d6e9f71011cf9, 24 pages, 72 cycles, 216 renders, 24 unrendered disposals, 72 second disposals, earlier depth attachments released.
- Extension: 2dd0062a2f9a6bbacbbe20008d2e3447739dbe99, 34/48 pairs passed; failures isolated in bilateral and chromatic, not silently counted as success.
- Chromatic: 33525fefc5fc4e894e264ecd86be019ec0fc6f55, 56 pages, 24/24 comparisons, 168 cycles, 42 peer renders, 18 implicit releases. The original default/null center failed in a separate diagnostic (null.add); explicit center is the reference. Center-only fix and combined ownership fix are distinguished.
- Bilateral: 9dca92247d238f13017280974c7e550633cec6d5, 18 pages, 8/8 pairs, 54 cycles, 12 peer renders, six implicit releases. Full image maximum difference zero between rendering-only and combined ownership variants; independent negative regression test verifies both axes.
- Multipass: 84f5619b53b325b68c16e9c639d9c207a04118d5, 48 pages, 24/24 pairs, 144 cycles, 36 peer renders, 18 implicit releases; image maximum difference zero for FSR1, lensflare and depth of field.
- In the tested recreation scenario engine-tracked texture counts grow 5/7/9 before the fix and remain 3/3/3 after it; original tracked bytes 28672/40960/53248 versus 16384/16384/16384 for the original three-effect candidate. Explicit and shared input resources remain owned by their callers; pass resources remain owned by the pass.
- The combined integration extends the ownership unit test matrix to all 12 effects. The 10-effect independent ownership candidate deliberately excludes the two rendering-dependent changes.

## Decisions and limits

Keep independent patches separate; the combined branch is only a local integration witness. No submission, merge to upstream, or change to the existing public PR. Exact integration tests were executed by the user; this evidence commit changes documentation only and does not imply a new test execution. Engine counters are not measured process VRAM. There is no universal memory or performance guarantee. Internal RTTs borrowed after their owner's disposal, arbitrary graph lifetime, multiple devices, long sessions and other GPU vendors remain outside the established guarantees. A new review must confirm the upstream base and overlap before any submission.

LAB-009: retain the original smaller candidate 150ffaa22eb0aefc2c695405b91e9cbc5696bbc5, not the experimental fast path. Partial timing analysis 21e0d2d31380b3694d6003a00a806917f00eb8b5: 14/16 complete blocks, 448 timed samples and 168 warmups; no demonstrated speedup; two WebGL struct blocks missing. Do not retry stalled benchmarks merely to obtain a green marker.
