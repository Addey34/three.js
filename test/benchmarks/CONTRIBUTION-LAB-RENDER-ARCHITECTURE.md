# Common renderer architecture — first verified map

Source pinned at ac926522cc6c56dbf89c9d914791da28367b4b31. Fork-only knowledge base; not upstream documentation. Focus on the normal common-renderer object submission path, not every render pass or backend.

| Stage | Source anchor | Verified role |
|---|---|---|
| Render list identity | [RenderLists.get](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/RenderLists.js#L53-L65) | Retrieves or creates a scene/camera render list. |
| List lifecycle | [RenderList.begin](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/RenderList.js#L224), [getNextRenderItem](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/RenderList.js#L257), [finish](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/RenderList.js#L412) | Resets lists, reuses render items, finishes the list. |
| Scene projection | [StandardDrawingPipeline.project](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/StandardDrawingPipeline.js#L182-L265) | Traverses objects, applies group render order, calculates projected depth, submits geometry/material/group items and collects lights. |
| List construction | [push](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/RenderList.js#L309), [unshift](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/RenderList.js#L352) | Adds render items to the appropriate list; consider reversed depth and material classification. |
| Sort | [Renderer](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/Renderer.js#L2200-L2209), [RenderList.sort](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/RenderList.js#L400) | Normal render path finishes the list, then sorts when sortObjects is true. |
| Default comparators | [Opaque](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/RenderList.js#L14), [reverse](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/RenderList.js#L45) | Opaque priority groupOrder, renderOrder, projected z, id. Reverse comparator is separate. |
| Submission | [Renderer](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/Renderer.js#L2290), [_renderObjects](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/Renderer.js#L3772) | Iterates list in order, forwards object/material/group/clipping context and pass id. |
| Render object and backend | [renderObject](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/Renderer.js#L4023), [_renderObjectDirect](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/Renderer.js#L4173-L4217), [RenderObjects.get](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/RenderObjects.js#L100-L126) | Render object management and actual backend draw dispatch. |

## Useful intervention points

- [setOpaqueSort](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/Renderer.js#L2617): same-build comparator reproduction. Not a substitute for source-patched performance measurements.
- [setRenderObjectFunction](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/Renderer.js#L3277): correctness-only submission-order instrumentation; always forward to renderObject. Disable for profiling.
- Render list counters alone do not prove draw order or pixel equivalence. Submission order alone does not prove every GPU command or shader result.

## Boundaries for future investigations

Other paths (compileAsync, bundles, shadows, transparent double passes, multi-camera and clipping) require their own source traversal and targeted tests. Do not infer their behavior from the simplified scene. Treat object visibility, material groups, list reuse and custom comparators as relevant invariants only when the change touches them. WebGLRenderer's separate legacy path is not automatically covered by a common-renderer patch.

This first map records actual source anchors, not a complete dependency graph. Future sections should be driven by demonstrated issues rather than speculative engine-wide optimization.

## Pilot decision

Corrected optional QUnit head 83c8c40b6501eb73e0439766f1d8fcf1c4c33138: [CI](https://github.com/Addey34/three.js/actions/runs/47610801718) six successful jobs, 2058 core and 161 addon tests, five shards each reporting 114 successful screenshots. No explicit retry or device-loss messages found in those logs. [Focused smoke/lint/order run](https://github.com/Addey34/three.js/actions/runs/47611495257) green. Prefer this candidate with two persistent regression tests, subject to contributor review and final upstream check. No submission yet.
