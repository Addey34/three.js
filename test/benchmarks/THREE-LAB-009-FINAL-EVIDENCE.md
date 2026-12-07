# LAB-009 — Final evidence and candidate selection (2026-12-07)

## Decision

Retain the D implementation and its E minimal review commit `150ffaa22eb0aefc2c695405b91e9cbc5696bbc5` (parent `ac926522cc6c56dbf89c9d914791da28367b4b31`). G is experimental, not selected. This evidence-only branch is based on E proof `8af74c055a6540c9775a2a9326228a27a5657a48`, so it preserves D's engine and exact permanent tests. No upstream submission is authorized by this decision. Status: FUNCTIONAL_REGRESSION_PROVEN; PERFORMANCE_INCONCLUSIVE; REVIEW_CANDIDATE_SELECTED.

## Functional evidence

Original compiler failed to register struct members in the current shader stage before compiling a layout function when arguments were shared between stages. Silent incorrect pixels were reproduced. B's StructNode-only approach did not cover context/toVar compositions. D resolves recognized struct argument types during layout argument preparation, preserving stage-local registration and includes.

D (25c1974a9682d2fe9f901276de3245a8d15a8dd1): 128 differential pages, 256 rendered witnesses including baseline, 64/64 candidate pages, 128/128 candidate pixels. Original: 192 failed member lookups, 52 incorrect pixels. Candidate: zero. Both physical NVIDIA WebGPU and WebGL fallback (ANGLE D3D11). FunctionNode identity reuse observed, not a direct cache hit count.

E exact permanent tests: original 0/12 assertions, candidate 12/12; no skips, physical backends. Original TSLCore.js SHA256 19666e8ff53b06ded688eaf05ff104f9a9886e68758b88e9c868ff673c14088c; candidate 7d7dc09bd5891ede309766552051a9e5fc0e0a0b148268b14d66aca5cf287200. npm test passed: lint, 2058 core and 161 addons, one preexisting TODO. Deprecation, HTTP404 and process cleanup warnings remain. G likewise passed functional matrices and official suite. E changes only src/nodes/tsl/TSLCore.js and test/unit/src/nodes/tsl/TSLFnLayout.tests.js relative to baseline.

## Compiler timing

F: 36 pages, 288 timed builds, 108 warmups, all functional witnesses pass; WebGPU struct median +24.59% relative to original controls, with baseline noise up to 34.78%. G adds stage registration fast path. R3/R4 stalled on original WebGL struct arm A, repeat 2; no isolated cause. H (21e0d2d31380b3694d6003a00a806917f00eb8b5) analyzed 14 complete A/A/C/D blocks out of 16: 56 pages, 448 timed builds, 168 warmups. Excludes two complete pages from each incomplete attempt; WebGL struct repeats 2 and 3 missing. R3 report SHA256 9e91c2bf6b5d0f59a0e905bf4b488ede8cfd153776c046ae5004409fd9cbfccf; R4 eff49baa27a73c1bb365fd8d52aace6901670b827cb6c7b6b83fb30f3a78ad9c.

Median relative differences across complete blocks (negative is faster; C=initial D implementation, D arm=G fast path):
| Backend / case | Blocks | Initial | Fast path | Fast path vs initial | Median A/A noise |
|---|---:|---:|---:|---:|---:|
| WebGPU ordinary | 4/4 | -8.60% | -6.33% | +2.08% | 24.77% |
| WebGPU struct | 4/4 | -3.70% | +1.16% | +2.27% | 20.51% |
| WebGL ordinary | 4/4 | -5.41% | +5.81% | +8.33% | 19.74% |
| WebGL struct | 2/4 | -6.35% | +2.27% | +12.14% | 24.03% |

Maximum A/A noise 36.73%; differences not conclusive. G has no demonstrated performance advantage and assumes current-stage named type is sufficient without resolving the actual argument. Retain D; no general speedup or no-regression timing claim. F and H are separate campaigns; do not aggregate medians. CPU NodeBuilder.build duration, synthetic graphs, not GPU time or FPS. Source: user-provided terminal captures, including H JSON summary; raw local reports not independently retrieved. Missingness may bias timings. No further automatic retries.

## Review limitations

Named struct collisions and unusual names are not exhaustively tested; existing registry is keyed by name per stage, not a new collision policy. Compute and additional hardware/browser coverage not exhaustively qualified. Candidate D retains internal builder registry access and additional type resolution for recognized struct parameters. Before upstream submission, recheck current dev, overlapping fixes, issue discussion, project contribution policy, and whether maintainers prefer a different design. Do not combine with other labs or alter the existing official PR. The minimal candidate remains unchanged; this document is not intended for upstream inclusion.
