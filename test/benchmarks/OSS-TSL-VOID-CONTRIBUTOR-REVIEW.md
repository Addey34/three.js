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
