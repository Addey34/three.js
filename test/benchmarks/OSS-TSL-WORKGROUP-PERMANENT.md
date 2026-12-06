# Exact workgroup permanent tests A/B

Draft PR #4 at 5c270910b88221b49a3298e81b1b132069924283. Source identical to candidate fa2c78bc2ef84ae59d77a5d483c39f9f7d340d11. Same permanent tests on both variants; original engine restored for baseline. Require actual WebGPU and WebGL backend, two new QUnit tests with two array readbacks each, eight previous tests (12 assertions), baseline exactly two failures with missing workgroup declaration and candidate 16/16 assertions. Reject soft skips and candidate browser errors. Focused lint covers all three changed files. No modifications to PR or engine in this qualification branch.

Prior extended A/B run 47617467592 passed both diagnostic gates (13/16 baseline,16/16 candidate), all 256 candidate output and 256 witness values correct. Pure/dependent Fn callback counts 1/1 vs 1/2. Software GPU only. No timing performance claim. No upstream submission.
