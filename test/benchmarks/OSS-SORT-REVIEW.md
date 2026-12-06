# Opaque sort — final technical review

2026-12-06. Fork only. No upstream submission authorized.

## Candidate

Preferred: [fork draft #2](https://github.com/Addey34/three.js/pull/2), exact head `83c8c40b6501eb73e0439766f1d8fcf1c4c33138`, baseline `ac926522cc6c56dbf89c9d914791da28367b4b31`. Source change identical to fork draft #1 (f4210a04afaa36ae22bba2c64fa9fa947d4ed60d). Exactly three changed files: one source line, 80 lines of two regression tests, one import. Exact source and import diffs verified. No generated files, dependencies or configuration changes.

Related issue: [#35819](https://github.com/mrdoob/three.js/issues/35819). Credit Zacsluss for original opaque-sort allocation observation and workaround. This is not a fix for the primary lights-cache issue.

## Why this change is correct

For numeric depths, unequal ordered numbers give a subtraction with the same sign as the proposed -1/+1, including subnormals and infinities. Equal depths still use the existing ID tie-breaker. NaN makes both relational comparisons false, so the original subtraction is returned and remains NaN. Array.sort treats a NaN comparison result as +0. The comparison magnitude is not used by sort. The original comparator is not a total order for arbitrary NaN mixtures; do not claim new total-order behavior. Non-numeric depths are outside the verified contract. The two higher-priority ordering checks, transparent sort and custom comparators are unchanged.

The repeated isolated test harness at the exact preferred head passed all seven assertions on both baseline and candidate and detected five deliberate mutations (reversed comparison, ignored ID, group, render order, changed NaN behavior). Official QUnit includes both new tests; tests protect existing behavior, not an allocation threshold.

## Evidence at the exact preferred head

- [Official CI](https://github.com/Addey34/three.js/actions/runs/47610801718): six successful jobs, 2058 core and 161 addon tests, zero failures.
- Recounted E2E logs individually: 570 distinct Diff records, 114 per shard, 551 displayed 0.0%, 19 displayed 0.1%. Runner accepts actual difference strictly below 0.1%; printed values are rounded to one decimal. No explicit retry, browser restart or device-loss messages in these five logs. This checks coverage of the reported comparison count; it is not exhaustive rendering equivalence.
- [Read size](https://github.com/Addey34/three.js/actions/runs/47610801726): successful.
- [Same-build WebGPU reproduction, focused lint, submission order](https://github.com/Addey34/three.js/actions/runs/47611495257): success, SwiftShader, 6 identical mesh-order arrays (6000 positions), static screenshot identical. Instrumentation separate from performance.
- Both archived-data auditors rerun: 44 runs, 94 files, 1261 arithmetic assertions, 969152 heap sample references. [Full report](OSS-SORT-EVIDENCE.md) and [reproduction](OSS-SORT-REPRO.md).

## Practical effect (native Windows WebGPU)

| Scene | Sampled allocation kB/frame A → B | Minor GC A → B |
|---|---:|---:|
| 1000 dynamic | 294.42 → 193.09 | 51 → 32 |
| 3000 static | 934.51 → 564.52 | 79 → 45 |
| 3000 dynamic | 933.56 → 565.26 | 78 → 47 |

Six adjacent A/B pairs reduced sampled allocation by 33.93–39.61%. Across 3600 timing frames per variant, minor GC count 208 → 124 and cumulative minor GC duration 68.691 → 41.271 ms (27.420 ms absolute, about 0.00762 ms/frame). Major GC 0 → 0. CPU median improved in four of six pairs, worsened in two. Machine had competing workloads, samples are synthetic and few per scenario, historical Linux adapter identity is unverified. No claimed universal CPU speedup, GPU execution-time gain, FPS increase or major GC improvement. Sampling is estimated volume, not exact allocated bytes. The performance source is unchanged between the two drafts.

## Submission decision

Technically qualified in the documented scope. Stop further testing unless a new specific concern can alter the decision. Target upstream dev, which still matched the baseline at review. Three targeted open-PR searches (painterSortStable, 35819, opaque sort) returned no matches; not exhaustive. Recheck immediately before submitting.

Remaining mandatory gate: contributor personally reads the diff and relevant tests, understands the numeric contract and tradeoffs, has personally tested the behavior, reviews a short description in their own words, and explicitly approves submission. The contributor executed the native benchmark; their personal code review is not yet attested. Keep only one upstream PR. No automated publishing, reviewer requests, merge or issue closure. Raw hardware traces remain private unless inspected and separately approved; aggregate metrics and reproducible code already available in the fork. Respect the upstream AI policy and maintainer preference for concise communication.
