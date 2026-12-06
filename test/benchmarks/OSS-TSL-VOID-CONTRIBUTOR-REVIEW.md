# Contributor review handoff — void calls (draft; not submitted)

Candidate: [fork PR #3](https://github.com/Addey34/three.js/pull/3/files), exact HEAD 554193fa0ac496d826c2207480c5ac2822fbe5c7. Base ac926522cc6c56dbf89c9d914791da28367b4b31. Review the engine hunk first, then the two test files. The patch only changes the emission of calls whose resolved function type is void. It emits the call as a flow statement and returns an empty snippet; other function types keep their expression. The previous snippet could be discarded by statement construction.

## Personally check before submission

- Explain why the prior return value is lost and why addLineFlowCode is appropriate for a void statement.
- Verify that two separate calls execute twice; the native WGSL/GLSL structural tests count two statements and the storage test verifies value 4 for direct and nested layout calls.
- Run a focused reproduction personally, not just inspect a green CI badge. The exact strict harness is at commit 9833780e997991785c894690f73b6e4845c13d68 on experiment/tsl-void-runtime-qualification. From a separate checkout at that exact commit, npm ci, then run node test/benchmarks/oss-tsl-void-runtime-runner.mjs with OSS_VARIANT=candidate (PowerShell: $env:OSS_VARIANT = 'candidate'). This launches Chromium headful and checks both actual backends. On Linux CI use xvfb-run -a. Local Windows execution of this particular harness has not been verified; browser/driver differences may require diagnosis. Do not count fallback or missing-backend results as qualification.
- The existing baseline comparison restores the original FunctionCallNode.js from the base SHA. Do this only in the separate experimental checkout, never in the personal project or PR branch. Set OSS_VARIANT=baseline for the expected failures. See the exact workflow at the same harness revision. Official run 47615855345 reproduced all four target failures and candidate 18/18 assertions.
- Verify the original issue #35740 is not claimed fixed. It motivated the investigation, but the reproduced void-call defect is distinct. The parser input convention for native WGSL explicit -> void is specific to the current TSL parser; the emitted WGSL uses valid omitted void result type. Bare Fn(...).setLayout({type:'void'}) without explicit Fn type is outside this fix.
- Recheck upstream dev, open PR #35494 and duplicates before opening a PR. If upstream has changed, rebase and requalify. Three.js AI policy requires personal review, testing and ability to explain; no attestation has been made on the contributor's behalf.

## Proposed upstream description (short, edit personally)

Title: TSL: Emit void function calls as statements

Related discussion: #35740 (separate defect found while investigating shared variable scope; does not resolve that issue).

Function calls with a void return type can be dropped when used as statements. Emit the call into the flow instead of returning an unused expression. Calls that return a value are unchanged.

Add regression tests for repeated native and layout calls in WGSL/GLSL, and storage writes from direct and nested layout calls. The focused GPU A/B reproduces the lost effects on the original engine and correct results with this change. Official unit and screenshot CI pass on the fork.

## Evidence and limits

Official CI 47615408438: all six jobs, 2061 units, 161 addons, 570 accepted graphical comparisons. Focused lint 47616694337 passed. Strict A/B 47615855345 and control-flow A/B 47616295357 passed. Hosted software adapters only. Bot startup_failure separate. Combined experiment is not a dependency of PR #3; its first headful global test timed out after storage texture validation errors, and the official headless A/B is in progress. No upstream submission or merge. This document is a preparation aid, not an authorization or personal review certificate.

## Contributor Windows candidate execution (2026-12-06)

Contributor supplied a PowerShell execution transcript showing detached checkout 9833780e997991785c894690f73b6e4845c13d68, npm ci success (228 packages; npm reported one low severity vulnerability), OSS_VARIANT=candidate, and successful strict runtime gate. Parsed the supplied transcript locally: 11 test records, 18/18 assertions, no skip markers, no GPU/GL errors, device loss or browser logs. Runtime 308 ms (QUnit duration, not a performance benchmark). Actual WebGPU adapter nvidia/blackwell, isFallbackAdapter false; WebGL2 ANGLE NVIDIA GeForce RTX 5070 Ti Direct3D11. Direct and nested storage effects 4; native WGSL and GLSL each 4, witnesses 91. This establishes contributor-executed candidate testing on a physical GPU based on the provided transcript. SHA256 of supplied raw transcript: 96404f17da54861301fb7b1b1f50b60374aedb3fc9bdebb3c6b6aa4e07e07ba1 (10822 bytes); raw transcript not published, because it contains local user paths. Hardware baseline not yet run for this defect. Earlier software A/B remains valid. No personal source-review attestation inferred from execution alone. Do not run npm audit fix on the pinned checkout; investigate separately if needed. No upstream submission authorized by this test result.

## Contributor physical GPU A/B completion (2026-12-06)

Contributor supplied the subsequent PowerShell transcript in chat. At the existing detached runtime-harness checkout, git restore selected the original FunctionCallNode.js from ac926522cc6c56dbf89c9d914791da28367b4b31, OSS_VARIANT=baseline. The strict gate completed: 14/18 assertions, exactly four expected failures, no other failures, no skip markers, no GPU/GL errors, device losses or browser logs. Direct and nested layout writes each returned 0 instead of 4. Native WGSL and GLSL each returned 0 instead of 4 while both witnesses remained 91. Adapter again nvidia/blackwell nonfallback and ANGLE RTX 5070 Ti D3D11. Twelve existing layout assertions and both native witnesses passed. Compare contributor candidate transcript: 18/18, all four targeted values 4. QUnit durations 313 vs 308 ms are not a benchmark. User then restored FunctionCallNode.js from HEAD; git status --short showed only untracked oss-tsl-runtime-results/. This is transcript evidence supplied by the contributor, not independently executed by the assistant or a cryptographically attested environment. Both physical variants now tested by contributor. Preserve the earlier raw transcript privacy; do not publish personal paths. Personal code review/ability to explain and explicit upstream submission authorization remain unconfirmed. No engine changes, no upstream post.
