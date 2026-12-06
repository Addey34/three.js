# OSS-THREE-003: workgroup layout cache review

Fork-only [draft PR #4](https://github.com/Addey34/three.js/pull/4), head 5c270910b88221b49a3298e81b1b132069924283, base ac926522cc6c56dbf89c9d914791da28367b4b31. Upstream dev rechecked at ac926522cc6c56dbf89c9d914791da28367b4b31. 1 commit; src/nodes/core/NodeBuilder.js (+11/-1); src/renderers/webgpu/nodes/WGSLNodeBuilder.js (+2/-0); test/unit/src/nodes/tsl/TSLFnLayout.tests.js (+50/-1). No previous OSS candidate, generated build or experimental workflow in PR.

## Root cause and correction

WGSLNodeBuilder.getScopedArray registers declarations on its own scopedArrays map. NodeBuilder.buildFunctionNode shares compiled layouts by backend/stage unless marked builder-dependent. When a reused layout alone references a workgroup array, a second builder can reuse function code without declaring the array. Existing per-builder cache mechanism for uniforms already propagates through nested calls. Extract markFunctionAsBuilderDependent and call it in getScopedArray as well as getUniformFromNode. This intentionally recompiles affected layout functions per builder; it does not change ordinary VarNode semantics, public APIs or unrelated cache policy. It does not fix upstream #35740. #35130 also touches both engine files for texture dimensions and sampler changes, not these exact hunks in the retrieved diff; targeted PR search is not exhaustive.

## Evidence

- [Original reproduction 47617004472](https://github.com/Addey34/three.js/actions/runs/47617004472): 7/8 MATCH; second reused layout missing ossShared declaration, invalid dispatch and zero witness.
- [Candidate 47617202681](https://github.com/Addey34/three.js/actions/runs/47617202681): 8/8 MATCH, 128 outputs and 128 witnesses correct, no errors or browser warnings.
- [Extended A/B 47617467592](https://github.com/Addey34/three.js/actions/runs/47617467592): 16 kernels per variant, original 13 MATCH / 3 GPU_ERROR, candidate 16 MATCH. The three failures are second reused layout, second nested layout with unnamed array, and second counted dependent layout. Atomic and neighbor/barrier controls pass on both. Atomic returned old values compared as a permutation per workgroup; final counter must equal eight times offset. Pure Fn callback count remains 1 for two shaders, dependent count changes 1 to 2. This is a compilation-count proxy, not a timing benchmark.
- [Exact permanent test A/B 47617761803](https://github.com/Addey34/three.js/actions/runs/47617761803): both expected gates green, original 14/16 assertions, candidate 16/16. Two genuine array readbacks in each new test, direct/nested layout; second shader fails on original with unresolved WorkgroupArray, succeeds on candidate. Existing 12 assertions on WebGPU/WebGL pass in both without soft skips. No candidate GPU error, loss or warning. Focused ESLint on all three modified files passed.
- Hosted adapter Google SwiftShader (software), existing layout controls include WebGL fallback; workgroup feature is WebGPU-only. No physical GPU, cross-browser, or wall-clock performance claim.

## Independent archive audit

Downloaded four archives, verified exact SHA256 and ZIP CRC with Python hashlib/zipfile. Recomputed 32 matrix classifications from raw outputs, error records and witnesses, expected values, per-workgroup atomic permutations, and cache counts. Checked all 1,024 matrix output/witness values against recorded classifications, 32 shader records (one per case), and exact three baseline failure identities. Checked 32 QUnit assertion records and 128 new-test array elements, exact pass/fail counts, no skip markers, no candidate errors or browser logs. All audit checks passed.

| Artifact | SHA256 |
| --- | --- |
| 15973734062 | f8bac5dab88c70c9d32f99b1ae46e07d136a5411fb8749bf3daa89b130fd063b |
| 15973692819 | b5748bbc412a2ebe953a769e7edd92382d0effb33a98c0cfb6eefede02263581 |
| 15973214619 | aad7c448d10e61b85aa4c5b998db71be2d95e82f4cca477a641388cfa4ab9dd9 |
| 15974660155 | 7851f195b3c1a6ac389c4914600b89dd0ede6c8c91f94278ce6adbe59c39ce22 |

## Official CI and stopping rule

[CI 47617685068](https://github.com/Addey34/three.js/actions/runs/47617685068): main job passed (2058 unit,161 addons, lint, circular dependencies, examples); five E2E jobs pending at first inspection. [Read size 47617685024](https://github.com/Addey34/three.js/actions/runs/47617685024) passed. Bot 47617685242 startup_failure (no jobs). Stop expanding experiments unless a concrete failure or reviewer concern appears. Functional qualification complete in tested scope; final E2E and review remain. Before upstream: recheck exact heads and duplicates, personal review/test/explanation, explicit submission authorization. No upstream post or merge.

## Final CI closure (2026-12-06)

All six jobs of official run 47617685068 passed at exact PR #4 head 5c270910b88221b49a3298e81b1b132069924283. Five E2E jobs each contain 114 screenshot diff records; 570 distinct files total, 551 displayed 0.0%, 19 displayed 0.1%, within the runner acceptance threshold. Rounded output does not establish pixel identity. No matching explicit retry, restart or device-loss records in checked logs. Main job, focused lint, read-size and exact permanent-test A/B all passed. Bot startup_failure remains a separate reservation. Freeze functional development; human review and explicit upstream authorization still required.
