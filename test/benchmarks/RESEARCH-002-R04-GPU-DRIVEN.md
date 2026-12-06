# RESEARCH-002 R04 — GPU-driven visibility compaction and indirect draw

Pinned engine ac926522cc6c56dbf89c9d914791da28367b4b31, source tree e31f161669ca8bb9d6b706c3a831ef8a571a16ab. No engine or application changes.

R03 run 47628089502 at 9e9097d69bfc9cd5a954d690ddaec49b27a04a78 qualified 39 instrumented renders and 15 pixel witnesses. Regular group reprojects and calls backend.draw 256 times per stable frame; both bundle types reuse without those calls and queue one bundle. Static move explicitly records, dynamic move reuses; membership updates record once; camera move reuses. Same images across modes, software SwiftShader, no unexpected errors. These counts are preparation operations, not native GPU draw counts or frame time.

## Existing architecture, do not reinvent

- [IndirectStorageBufferAttribute](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/common/IndirectStorageBufferAttribute.js): storage/indirect buffer, native WebGPU only.
- [Official struct drawIndirect example](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/examples/webgpu_struct_drawindirect.html): GPU writes draw arguments using storageStruct and atomic operations.
- [MeshletDrawingPipeline](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/examples/jsm/pipelines/MeshletDrawingPipeline.js#L825) already implements object/cluster culling, LOD, indirect compute dispatch, compact queues, indirect draw arguments and optional hierarchical depth occlusion. Capacity/overflow management and multi-phase occlusion are part of that existing architecture. R04 is a small validation fixture, not a competing implementation.

## Experiment
256 candidate planes, fixed orthographic view; rectangle selection on integer grid IDs. Separate compute reset writes four non-indexed indirect arguments (vertexCount 6, instanceCount 0, firstVertex 0, firstInstance 0), then parallel selection and atomicAdd compacts visible IDs into storage buffer. Vertex shader maps instanceIndex through compacted IDs to positions. Render consumes indirect args; no CPU count/ID writes or readback before rendering. CPU reference InstancedMesh constructed only after indirect submission, readback for validation afterward. Six sequential selections including shrinking count, zero, sparse corner, growing to full and zero again: 256/64/0/12/256/0. Compare command words, sorted compacted ID sets (atomic order unspecified), duplicate-free, exact pixel hashes and red pixel counts, CPU backing arrays unchanged, no pre-render readbacks through instrumented API, native WebGPU adapter required. Each candidate invocation can append at most once, capacity N; no overflow case here. No performance thresholds.

## Boundaries
This is rectangular selection on fixed integer grid, not a general 3D frustum implementation. No depth occlusion, arbitrary transforms, LOD, indirect-first-instance feature dependency, transparency, dynamic GPU allocation, or hardware timing. CPU dispatches the compute and render calls; the GPU decides instance count and IDs. Software adapter does not prove performance on physical GPU. Readback is diagnostic only after indirect render, not part of its dependency chain. Do not migrate Galaxy 3D from r176 or add a new upstream PR on this evidence. 
