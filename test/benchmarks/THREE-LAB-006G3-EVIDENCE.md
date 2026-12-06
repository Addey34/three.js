# LAB-006G3 — Hosted evidence and decision gate
Exact commit bd4fdb5788fc3e1de06cfe888212e03e1520cba2, [run 47635956742](https://github.com/Addey34/three.js/actions/runs/47635956742) success. Native WebGPU on Google SwiftShader (fallback true), 27 pages, 2268 timed samples, 21 size/workload combinations. Each size/workload has three blocks of A original, B original repeat and C V3; 12 samples per page, 4 discarded warmups. All terminal witnesses equal. No GPU timestamp or FPS measurement.
## 1024 geometries
Medians of the three page medians, milliseconds. A and B are independently reported original controls, not pooled. 
| Workload | Submission A/B/C | Mutation + submission A/B/C | Elapsed incl. queue drain A/B/C |
|---|---|---|---|
| matrix-only | 0.55/0.60/0.50 | 0.65/0.70/0.60 | 14.00/13.70/13.75 |
| ordered | 1.60/1.70/1.20 | 2.20/2.20/1.80 | 19.20/19.30/16.05 |
| reverse | 1.65/1.70/1.20 | 2.20/2.20/1.70 | 19.20/19.05/15.50 |
| sparse | 0.70/0.80/0.80 | 0.90/0.95/1.00 | 14.65/14.65/14.95 |
| shuffled | 1.80/1.80/2.05 | 2.60/2.40/2.85 | 19.75/19.10/20.00 |
| compact-first | 1.70/1.65/1.10 | 2.15/2.10/1.55 | 20.60/20.30/15.70 |
| compact-many | 1.25/1.35/0.90 | 2.15/2.35/1.80 | 15.80/16.30/12.70 |

All four favorable 1024 cases have C submission below both A and B in all three blocks. Sparse and shuffled remain limitations: shuffled C exceeds both controls in all three blocks; sparse difference is small and A/A variability comparable. At 64 and 256, submillisecond medians and A/A overlap make some differences unresolved; no universal gain. Wall time with queue drain is not GPU execution time. G2 previously established identical bytes and images with 4096→1027 writes for ordered replacement and 4092→1026 for first-hole compaction.
## Decision
V3 has a credible API-driven workload, but its global scope still introduces costs on other workloads. Run this exact G3 campaign once on physical GPU first, retain raw JSON and confirm CDP GPU model. Do not select or submit an upstream patch yet. If gains are confirmed, compare the scope of the general renderer approach with a narrower producer-side improvement in BatchedMesh.optimize(): its destination ranges are ordered and contiguous after a hole, and such a patch may avoid penalizing unrelated sparse vertex updates. This is a design option, not an implemented or qualified alternative; its handling of pending ranges and index buffers must be reviewed independently. If hardware results are inconclusive, stop rather than add heuristic variants. No engine changes in this evidence branch.
## Reproducible local execution
Use the original G3 commit, not a moving branch. See THREE-LAB-006G3.md. A clean dedicated detached worktree, Node 26 (existing portable installation acceptable), npm ci, exact baseline module generated from Git, then node test/benchmarks/oss-lab-006-batched-performance-runner.mjs --hardware --expect-vendor=nvidia. Output: oss-lab006-batched-performance-results/result.json. The script refuses to overwrite an existing report directory. Upload the JSON to the conversation for independent analysis; no Git push required.
