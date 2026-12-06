# OSS-THREE-002: void function call review

## Scope and pinned source

Fork-only [draft PR #3](https://github.com/Addey34/three.js/pull/3), head 554193fa0ac496d826c2207480c5ac2822fbe5c7, base ac926522cc6c56dbf89c9d914791da28367b4b31. Upstream dev was still at that base when checked on 2026-12-06. One commit, three files: FunctionCallNode.js (+11/-1), TSLFnLayout.tests.js (+51/-1), TSL.tests.js (+35). No experiment files or dependencies in the PR.

A FunctionCallNode returned an expression even when the function's resolved type was void. The statement builder discarded the returned snippet. The candidate emits the void call into the flow via addLineFlowCode and returns an empty snippet. Nonvoid expression generation is unchanged. This is separate from the shared variable scope problem discovered during investigation of #35740 (gkjohnson; sunag's request for use cases). Do not claim to resolve that issue. Layout-only void typing remains a separate observation.

## Reproducible evidence

- [GPU A/B 47614987430](https://github.com/Addey34/three.js/actions/runs/47614987430): 24 scenarios each, both GPU steps pass. Original 12 MATCH / 9 WRONG_VALUE / 3 GPU_ERROR; candidate 15 / 6 / 3. Only storageVoid, storageVoidTwice, storageVoidNested change, all 0 to 4. The overall workflow failed because a separate native WGSL fixture omitted the explicit return type required by the Three.js parser.
- [Corrected code generation 47615181901](https://github.com/Addey34/three.js/actions/runs/47615181901): 10 cases per variant, both jobs pass. Six void cases have missing call sites on original and exact counts on candidate. Four nonvoid controls unchanged. Explicit input -> void is stripped from generated WGSL by the parser.
- [Strict runtime 47615855345](https://github.com/Addey34/three.js/actions/runs/47615855345): both jobs pass their expected A/B gates. Exact permanent QUnit storage test has two genuine assertions (original 0,0; candidate 4,4). Native WGSL and GLSL counter readbacks 0 to 4, canaries 91. All twelve existing layout assertions pass in each variant. Original 14/18, candidate 18/18. No soft skips, validation errors or device losses in the focused test. Earlier runtime run 47615684720 failed only on a harness count assertion (four logical tests expand to eight backend-specific tests).
- [Control flow 47616295357](https://github.com/Addey34/three.js/actions/runs/47616295357): both jobs pass. Six cases per variant, native WebGPU/WebGL and TSL WebGPU layout, uniform-controlled true/false branches plus three loop iterations, explicit parameters, reused functions. Original 0 across six; candidate 5,8 in each mode; all canaries 91. No validation errors, device losses or browser warnings/errors. Hosted WebGPU Google SwiftShader, WebGL ANGLE/Mesa llvmpipe; no native physical GPU or cross-browser claim.

## Independent archive verification, 2026-12-06

All six archives below were downloaded and checked locally with Python hashlib, zipfile and json. SHA256 matched GitHub metadata; ZIP CRC passed. GPU matrix individual name/state/logs agree with aggregate, classifications recomputed, exact three changed cases checked. Strict runtime verified assertion counts, statuses, no skip markers, both native canaries, and no error records. Control flow verified all six unique backend/mode/condition keys per variant, expected 5/8, value, canary, and empty error logs.

| Artifact ID | SHA256 |
| --- | --- |
| 15972524592 | b106c8629e0ea5c1d0ea9a1a8d7c0af19132b9f036161c9437e59e20373e6c91 |
| 15972798680 | e8b8fb2c5a18a2cb3dbdb2b04316b71d5052ffa88b61469fda8ee170150d9dd0 |
| 15972753668 | c1320b43256cb80ed70f4204d1485b2e97d4e5d2a9ed0114139e669a6f377188 |
| 15973511692 | 4da01d2afb33e06e16b90d2baafdede324acdfa812ba40329dba8a7ffcb1b8ea |
| 15973382966 | b568fe90c47c3e8ec7d756f9ee8ecf58d2af5ab2c97eb4aa30dea5a8bddf0d14 |
| 15973416821 | 9c117cf1abd45f6ada1454db0578e5ea72ec33ac2ea6d84ccfab02107c65c64b |

## Official CI and remaining gates

[CI 47615408438](https://github.com/Addey34/three.js/actions/runs/47615408438): main job passed (2061 unit, 161 addons, lint, circular dependencies, examples). Four E2E jobs passed with 456 distinct screenshot comparisons: 438 displayed 0.0%, 18 displayed 0.1%, no matching explicit retry/device-loss/restart records. Rounded display is not pixel-exact equality. Fifth shard pending at review snapshot. [Read size 47615408420](https://github.com/Addey34/three.js/actions/runs/47615408420) passed. Bot workflow 47615408665 startup_failure with no jobs; do not describe all workflows as green.

Stop adding experiments unless a concrete failure or reviewer concern arises. Functional qualification is complete for the tested scope. Full official CI remains pending. Before upstream: confirm exact head/base and no duplicate fix, verify focused test lint (official lint checks core), review source and tests personally, respect AI contribution policy, and obtain explicit submission authorization. The current report does not attest human review. No upstream post, merge or deployment.

## Final official CI result

All six jobs of run 47615408438 completed successfully at the pinned PR head. All five E2E jobs reported 114 distinct screenshot comparisons each (570 total, 551 displayed 0.0%, 19 displayed 0.1%); no matching explicit retry, restart or device-loss messages were found in the checked logs. Main job and tree-shaking remain green. Bot startup_failure remains separate. No more functional experiments required unless a concrete concern arises. Focused lint of the modified test files remains a final hygiene gate.

## Physical GPU candidate verification

Contributor Windows execution at exact runtime harness 9833780e997991785c894690f73b6e4845c13d68: 18/18 assertions, both actual NVIDIA Blackwell WebGPU (nonfallback) and ANGLE RTX 5070 Ti WebGL2, no errors or skips. Supplied transcript parsed locally; see OSS-TSL-VOID-CONTRIBUTOR-REVIEW.md. Hardware baseline and personal code review remain unconfirmed. No raw personal paths published.

## Physical GPU A/B closure

Contributor supplied successful baseline strict-gate transcript: 14/18, exactly four intended failures (direct/nested layout and native WGSL/GLSL values 0), witnesses 91, no GPU/GL errors or logs, same physical NVIDIA adapter as candidate 18/18. Source restored, only untracked results directory reported. Physical A/B now supported by contributor transcripts; not a new performance benchmark. See contributor review for details and limits. Human source review and submission authorization remain separate.
