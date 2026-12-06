# Exact PR runtime qualification

Fork-only branch from draft PR #3 head 554193fa0ac496d826c2207480c5ac2822fbe5c7. No engine or permanent test changes. Baseline restores exactly the original FunctionCallNode from ac926522cc6c56dbf89c9d914791da28367b4b31; both variants run the exact same permanent GPU test file in real QUnit (same CDN version as official suite). Require two genuine readback assertions, not a soft pass, a confirmed WebGPU backend and no GPU validation errors. The four existing layout tests must pass without soft skips.

Add native WGSL and GLSL function effects: two calls increment a private shader variable, then read the result. A separate nonzero canary in the same compute dispatch detects false zero results. Require original value 0 and candidate 4. WebGL fallback availability is explicit; if unavailable it is not qualified. This tests WebGL2 transform-feedback compute, not arbitrary graphics shaders. No upstream submission.

Official CI at PR head: 2061 core and 161 addon tests passed; read-size workflow passed. E2E jobs were still running when this branch was created. Bot startup failure separately reported, not evidence of code regression.
