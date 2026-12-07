# LAB-011 — Temporal attachments and effective MSAA resolve

Status: QUALIFIED_IN_TESTED_SCOPE — 2026-12-07.

Original engine: ac926522cc6c56dbf89c9d914791da28367b4b31.
Physical GPU: NVIDIA GeForce RTX 5070 Ti (Blackwell), Windows/Chromium, native WebGPU and ANGLE D3D11 WebGL fallback.

## Independent candidates

| Branch | Test-only baseline | Qualified candidate |
|---|---|---|
| fix/pass-history-texture-disposal | 3fbb08481cd2b93039f34fe464043ce1b5485c89 | f993f5632171c2b990d5b7cb4b72e6e6d93d69b2 |
| fix/webgl-effective-msaa-resolve | 7973f96955ec0ed17841054871be4cd4664c7268 | 14a8d0dd52cfe324b45bb3a4b63266ce7f85cd20 |

Proof runner revision: 3d88620bd8cabb0f2e346ac54e288cf00797bd4e.

## Final physical proof

- Ownership baseline: two failing tests, 28 assertions total, 12 expected failures (six per backend). Failures concern ownership of the cloned depth and release of owned history attachments.
- Ownership candidate: two passing tests, 28/28 assertions, no skips.
- Resolve baseline: two failing tests, 16 assertions total, four expected failures (frames 1 and 3, render and clear).
- Resolve candidate: two passing tests, 16/16 assertions, no skips.
- Both candidates: official lint, 2058 core + 161 addon tests passed, zero failures, one pre-existing TODO.
- Final marker LAB_011F_ALL_PASS present in local terminal capture dated 2026-12-07.

## Earlier experimental evidence

- History attachment boundaries: 12 sessions, 62 frames, zero ownership failures after the correction.
- MSAA boundaries: 14 sessions, 70 frames, zero failures after the correction.
- Integrated endurance: 168 lifetimes, 840 frames, 72 borrowed owner reuses, zero failures.
- Independent MSAA comparison: 16 sessions, 64 frames across baseline and candidate; four stale-color frames on baseline, zero on candidate.

## Limits

Other GPU vendors, WebGL multisampled-render-to-texture extension paths and general application graphs are not all covered. Resource counters are not physical VRAM measurements. Known addon HTTP 404 and Windows process cleanup messages were present despite passing official gates. No upstream submission is implied. Check upstream overlap and rebase before submitting.
