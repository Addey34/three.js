# RESEARCH-002 R02 — Conservative hierarchical culling

Exact engine ac926522cc6c56dbf89c9d914791da28367b4b31, no source changes. The previous R01 run 47626960150 at bf2904f33a94f9bf9480508d62540a26573e41b9 passed both backends: 18 independent trials, 36 view trials, 1440 timed submissions, same pixel hashes within each backend. Full view draws 1024/1/16 and 2048 submitted triangles for individual/global/chunks. Zoom draws 64/1/4, triangles 128/2048/512. The common WebGPU software adapter median of three full-view submission medians was 2.1/0.2/0.3 ms. Legacy WebGL software individual median 1.0 ms; global 0.0 ms at clock resolution, chunks 0.1 ms. No speed ratio for quantized zero, no physical GPU or execution-time claim. Images differ between backends; equality gate is within backend.

LAB-005 run 47626442318 at 4cbf59dbc1c1c9d758c33fe860cf188f3b8c716a passed exact npm r176 dependency gate and six lifecycle cycles. Safe shared bitmap: four cycles red surviving pixel and counters restored; premature DataTexture: texture count 2 -> 1 -> 2, red pixel; premature ImageBitmap: source dimensions 0x0, black survivor pixel, two GL_INVALID_VALUE (1281) errors. This is intentionally invalid ownership, not a confirmed Galaxy bug. Adapter ANGLE llvmpipe. Transfer only the ownership invariant and investigate concrete application call sites before changes.

## R02 source basis

- [Frustum.intersectsBox](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/math/Frustum.js#L232) tests the extreme positive box corner for each plane. Conservative candidate test, not exact intersection geometry. [setFromProjectionMatrix](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/math/Frustum.js#L97) takes coordinate system and reversed depth.
- [WebGLRenderer.projectObject](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/WebGLRenderer.js#L1884) returns for invisible objects, but ordinary Group is not a spatial culling node. It traverses children after testing parent renderability. Adding groups alone is not hierarchical culling.
- R01 spatial batches used aggregate spheres. R02 instead isolates an application-level hierarchy of world-space AABBs and compares against exhaustive tests of exactly the same leaf boxes. Not a replacement of Three.js sphere culling.

## Experiment

16,384 static AABBs in a 128x128 grid with deterministic z/extents. Build quadtree once, union child/leaf bounds, 4x4 objects per terminal node. 48 frusta (24 each in WebGL/WebGPU coordinate systems): six orthographic cases full/wide/medium/zoom/edge/outside and 18 perspective cameras varying position/FOV. Identical sorted candidate IDs to exhaustive AABB test required; duplicate IDs forbidden. Validate hierarchy containment; test deliberately broken root, verify comparison detects lost candidates. Test counts include internal and leaf tests; full scene may cost more than flat. No GPU, no draw-call or timing claims, no true occlusion or actual pixel validation. No dynamic transforms or stale-bound recovery. These are CPU-only visibility candidate tests. A future application integration must account for matrix transforms, animated bounds, shadow/reflection/multiple cameras, layers, transparency and picking. Do not set visible globally based on a single camera in multipass scenes.

## Decision

Measure number of tests and correctness, not pretend a lower test count guarantees a faster frame. If useful for spatially coherent assets, profile traversal and refit/build costs separately, and test a real rendering path. For a full view hierarchical overhead is expected. Avoid further research branches until results motivate them. No upstream change.
