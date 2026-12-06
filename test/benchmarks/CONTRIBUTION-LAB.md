# Three.js contribution lab — reusable qualification protocol

Fork-only working rules. 2026-12-06. Not upstream project policy or a claim of endorsement.

## Mission

Reduce maintainer review cost, learn the engine, and solve demonstrated problems. One useful contribution is better than many speculative AI-generated changes. Keep upstream submissions personally reviewed, tested and understood by the contributor. Always read current upstream CONTRIBUTING.md, AGENTS.md and PR template.

## Qualification gates (stop if evidence is missing)

| Gate | Required evidence |
|---|---|
| G0 Relevance | Existing issue or personally reproduced real problem; author credit; search active PRs and discussions; no speculative repository scans. |
| G1 Baseline | Pin upstream SHA, minimal repro, environment and observed/expected behavior; prove problem on unchanged engine. |
| G2 Architecture | Trace actual callers, data contracts, lifecycle, state invalidation, public APIs and backends. Identify out-of-contract inputs rather than silently broaden behavior. |
| G3 Patch | Smallest understandable diff, matched upstream style, no unrelated cleanup or generated bundles. |
| G4 Correctness | Targeted tests, original/candidate differential checks, relevant numeric boundaries, custom hooks, reuse/lifecycle; verify tests fail under plausible intentional mutations. |
| G5 Regression | Required upstream CI on exact head; focused test lint; relevant graphical fixtures and backend coverage; examine actual failures and coverage gaps. |
| G6 Performance | Isolated microbenchmark plus real engine workloads; balanced A/B and A/A controls, warmup, fixed fixtures, repeated independent runs, raw data, absolute and relative effects. Separate timing and allocation profiling. |
| G7 Portability | Relevant browsers, OS/GPU combinations and fallback paths; label untested combinations rather than extrapolate. |
| G8 Evidence | Archive integrity, independent arithmetic verification, source revision provenance, privacy review, reproducible minimal example. Keep raw evidence accessible where appropriate. |
| G9 Review | Adversarial review of code and evidence; independent human review when available; contributor personally understands, tests and approves; check latest upstream and duplicates. |
| G10 Submit/follow up | Explicit user authorization, concise PR, proper credit, honest limits. No mass comments, unsolicited reviewer requests, bypasses or automatic upstream merging. |

A gate is PASS only for its documented scope. A successful CI is not universal compatibility. More tests are not a substitute for relevant evidence.

## Performance measurement conventions

- Track CPU submission, elapsed frame intervals, GPU timing (when actually measured), sampled temporary allocations, retained memory, minor and major GC separately. Never substitute one metric for another.
- A profiler may change runtime behavior. Record measurement phases and configuration, browser version, adapter identity and environmental interference.
- Preserve unfavorable results and A/A variability. Use paired or balanced comparisons; report distributions and absolute effect. Do not promise statistically significant gains without an adequate design.
- Prefer representative scenarios with varied object count, ordering, materials, lights, passes and backend only when relevant to the hypothesis. Do not expand an optimization to other backends without evidence.
- Set an end condition before testing: reproducible benefit of practical value, no known unacceptable tradeoff, acceptable complexity. Investigate credible counterevidence; stop when further experiments cannot change the decision.
- For each archive: expected digest from a trusted source, ZIP integrity, exact source refs, raw trace boundaries, GC aggregation, per-frame statistics, sampled allocation tree and summary consistency. Check for invalid/missing measurements and mismatched workloads.

## Current pilot: opaque sort

See [evidence report](OSS-SORT-EVIDENCE.md) and [hardware lab](OSS-SORT-HARDWARE.md). Preserve original candidate f4210a04afaa36ae22bba2c64fa9fa947d4ed60d until an exact replacement head is qualified. Optional QUnit tests are in fork draft #2. The current issue is about a secondary observation in #35819, not the lights cache-key problem. Remaining: official test qualification, minimal reproduction, review of limits and personally approved submission. The performance evidence supports lower allocation pressure, not a universal CPU or FPS gain.

## Reusable knowledge after each contribution

Capture only proven findings: architecture entry points, invariants, reproduction, useful instrumentation, known failure modes and maintainer feedback. Maintain one concise record per investigation, pin source commits, avoid public disclosure of local machine traces without review. Apply these findings to personal projects only after testing their own workloads.

Suggested next contributions, in order of evidence: reproduce a relevant open issue, verify a maintainer-requested test for an existing PR, fix an observed bug, investigate a measured hot path. Respect contributor ownership and scope. No need to create a PR if verification alone is the useful result.
