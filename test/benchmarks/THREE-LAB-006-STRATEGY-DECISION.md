# LAB-006 — Strategy decision, software evidence and remaining gate
2026-12-06. F0b exact HEAD a7251e561fc789407bfdf9cbb153d758b5901af9, run [47633440634](https://github.com/Addey34/three.js/actions/runs/47633440634), success. 226 baseline comparisons for each of V3/V4 (452 candidate comparisons); 34 actual WebGPU readbacks each (68 comparisons), no validation error. Same-run 36 workloads, 8 rotated/reversed blocks, 4 implementations. Recording 16000 and native 768 updates/block. SwiftShader adapter, no physical GPU measurements. Full V2 test suite at 6f41a55f, run 47632746046: 2056 core +161 addon passed, 1 core TODO, 0 failures; V3/V4 not yet fully requalified.
## Native submission time (median ms / 768 updates)
| Pattern | Original | V2 | V3 | V4 |
|---|---:|---:|---:|---:|
| contiguous-64 | 8.50 | 2.10 | 1.75 | 1.70 |
| contiguous-reverse-256 | 58.90 | 10.10 | 6.10 | 6.35 |
| contiguous-shuffled-256 | 56.35 | 25.35 | 56.60 | 29.75 |
| sparse-shuffled-256 | 33.90 | 53.30 | 36.65 | 38.90 |
| dense-disjoint-256 | 35.25 | 55.05 | 37.60 | 59.05 |
| broad-disjoint-256 | 33.65 | 53.20 | 35.95 | 38.55 |
| duplicates-256 | 35.40 | 21.65 | 34.05 | 24.30 |
| wide-clusters-256 | 34.35 | 25.20 | 37.60 | 40.65 |
| nearly-sorted-256 | 34.05 | 9.70 | 5.95 | 6.15 |

V4 density heuristic is falsified as a robust predictor: dense-disjoint-256 keeps 256 writes / 3072 bytes for all versions but raises native median 35.25→59.05 ms (+67.5% vs original) and CPU-only recording 84.156→558.087 ms per 16000 updates. V3 native 37.60 ms (+6.7%), recording 111.993 ms. V4 recovers global merge in shuffled contiguous cases, but V2 already does this more simply and faster in this run. V4 also misses the wide-cluster holdout. Do not select V4 for the initial contribution.
V3 provisional lead for narrow linear consecutive interval coalescing: no sort, simpler than V2/V4, large gains on contiguous/reverse/nearly ordered. Preserves byte union; may retain redundant writes for arbitrary ordering. It still has real measured cost on no-merge workloads (e.g. sparse-reverse-256 34.35→42.35 ms), so not ready for upstream. V2 retained as qualified engine reference, not automatic choice for PR. Original remains acceptable and preferred for several workloads.
## Decision
Stop adding heuristic variants for now. Qualify on physical GPU first using the hardware kit and record exact adapter/model/driver plus raw samples. Compare V3 to original and V2, including no-merge workloads, absolute per-update cost and measurement variability; no universal speedup claim. A defensible contribution must demonstrate a useful real workload, bounded cost on common/sparse paths, code simplicity and full regression suite at its final exact commit. If hardware evidence does not justify a patch, record a negative result and close without upstream PR. No final strategy adoption, no engine source change, no PR or issue submitted. Galaxy R07D physical A/A and A/B also remains separate and open.
