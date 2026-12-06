# LAB-006F1 — Physical WebGPU qualification kit
This branch does not select a final strategy. It keeps the qualified V2 engine tree unchanged and prepares experimental V3/V4 modules from the same reference. F0b software comparison remains independent. No physical GPU execution has been performed by the author.

## Windows / NVIDIA local campaign
Use Node 26, Git, an idle Windows GPU, and a fresh disposable detached checkout. Do not run in an existing development tree or force clean any user files. From the existing fork clone:
```powershell
git fetch origin experiment/lab-006-hardware-qualification
git worktree add --detach ../three-lab006-hardware FETCH_HEAD
Set-Location ../three-lab006-hardware
npm ci
node test/benchmarks/oss-lab-006-hardware-run.mjs --expect-vendor=nvidia
```
For a rerun use a fresh detached worktree and retain the previous evidence. No automatic cleanup or Git push. For the RTX 5070 Ti, check the actual NVIDIA model/driver in the captured CDP SystemInfo report; a vendor match alone does not establish a specific GPU model. Do not accept the report if the system shows a different NVIDIA GPU or browser/driver mismatch.

## Gates
The launcher checks clean detached checkout, exact engine tree, Node major, generated module/report absence, then materializes baseline via Git and V3/V4 via the pinned recipe. It captures source SHA-256, Git HEAD, CPU and runtime, browser version, CDP GPU information, WebGPU adapter vendor/architecture and fallback status. Physical mode rejects known software adapters and unexpected vendor BEFORE the timed workload. Readback and timing must report the same adapter. 68 native readback comparisons and the 36-case four-way timing matrix are required. No Linux-specific software launch flags in physical mode. Failures are retained in the manifest; no retries or implicit evidence replacement.

## Evidence
- oss-lab006-hardware-results/manifest.json
- oss-lab006-hybrid-readback-results/native.json
- oss-lab006-strategy-results/native.json

CI --prepare-only verifies the setup without claiming hardware performance. Timing is CPU/API submission, with queue completion outside timed blocks. Review per-case medians, raw paired block measurements, calls/bytes, dense disjoint and shuffled holdouts, common paths and sparse regressions. Use no uncalibrated performance threshold; report absolute cost and dispersion. A physical pass does not authorize an upstream PR or a production patch. V2 remains the qualified source until final selection and requalification.
