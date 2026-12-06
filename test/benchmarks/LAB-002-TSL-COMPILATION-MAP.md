# LAB-002 — TSL compiler architecture, source-anchored map

Pinned baseline: ac926522cc6c56dbf89c9d914791da28367b4b31. This document describes the inspected revision, not a permanent public API guarantee. No engine modifications, no new upstream submission. PR #35848 is open, official checks green as of the preceding review; maintainer response pending.

## Mental model

JavaScript Fn() creates a deferred node graph rather than executing the GPU algorithm in JavaScript. ShaderCallNodeInternal resolves inputs; a layout can lead to a separately generated FunctionNode, or a call may expand inline when inputs cannot be resolved. The builder runs setup, analyze, generate, and then backend-specific shader assembly. In the analyze pass fragment precedes vertex so varying reads inform vertex generation. Layout compilation is itself a nested setup/analyze/generate sequence.

```mermaid
flowchart TD
  A["TSL JavaScript / Fn()"] --> B["Node graph and stack"]
  B --> C["setup: resolve nodes and inputs"]
  C --> D["analyze: count usage, liveness"]
  D --> E["generate: expressions and flow statements"]
  C --> F["layout function: nested build stages"]
  F --> E
  E --> G["Backend shader assembly"]
  G --> H["WGSL / WebGPU"]
  G --> I["GLSL / WebGL fallback"]
  H --> J["Driver validation and execution"]
  I --> J
```

## Source anchors
- Node build entry: [Node.js:1138](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/nodes/core/Node.js#L1138)
- Builder orchestrates stages: [NodeBuilder.js:3917](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/nodes/core/NodeBuilder.js#L3917)
- Stage flow isolation: [NodeBuilder.js:3329](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/nodes/core/NodeBuilder.js#L3329)
- Node data/cache selection: [NodeBuilder.js:2321](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/nodes/core/NodeBuilder.js#L2321)
- Read usage: [NodeBuilder.js:1440](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/nodes/core/NodeBuilder.js#L1440)
- Uniform registration: [NodeBuilder.js:2488](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/nodes/core/NodeBuilder.js#L2488)
- Variable registration: [NodeBuilder.js:2529](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/nodes/core/NodeBuilder.js#L2529)
- Statement emission: [NodeBuilder.js:2770](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/nodes/core/NodeBuilder.js#L2770)
- Layout function cache: [NodeBuilder.js:2883](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/nodes/core/NodeBuilder.js#L2883)
- Stack DCE predicate: [StackNode.js:35](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/nodes/core/StackNode.js#L35)
- Stack reverse analysis: [StackNode.js:534](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/nodes/core/StackNode.js#L534)
- Var liveness: [VarNode.js:95](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/nodes/core/VarNode.js#L95)
- Assign liveness: [AssignNode.js:96](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/nodes/core/AssignNode.js#L96)
- Property liveness: [PropertyNode.js:81](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/nodes/core/PropertyNode.js#L81)
- Function JS entry: [TSLCore.js:1263](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/nodes/tsl/TSLCore.js#L1263)
- Layout or inline selection: [TSLCore.js:529](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/nodes/tsl/TSLCore.js#L529)
- Function statement classification: [TSLCore.js:1236](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/nodes/tsl/TSLCore.js#L1236)
- Call expression emission: [FunctionCallNode.js:171](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/nodes/code/FunctionCallNode.js#L171)
- WGSL scoped declarations: [WGSLNodeBuilder.js:1961](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/webgpu/nodes/WGSLNodeBuilder.js#L1961)
- WGSL shader assembly: [WGSLNodeBuilder.js:2524](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/webgpu/nodes/WGSLNodeBuilder.js#L2524)
- GLSL shader assembly: [GLSLNodeBuilder.js:1774](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/src/renderers/webgl-fallback/nodes/GLSLNodeBuilder.js#L1774)
- Existing GPU-free codegen: [code.js:12](https://github.com/mrdoob/three.js/blob/ac926522cc6c56dbf89c9d914791da28367b4b31/test/unit/tsl/code.js#L12)

## Distinct concepts that must not be conflated

- Build stage: setup/analyze/generate, not shader stage vertex/fragment/compute. NodeBuilder.build iterates both; flowStagesNode temporarily replaces flow, vars, declarations, local cache, stack and flowBlock and restores them.
- Node.global: selects globalCache within the builder rather than ordinary cache; it is not WGSL address space. getDataFromNode additionally selects shader stage and may select sub-build data.
- Layout function code cache: per renderer backend object and shader stage, keyed by shaderNode identity; builder-dependent functions have a per-builder cache. Uniform registration marks the current function; dependency propagates from callee to caller. A separate cache layer from node snippets, node graph cache keys, GPU pipeline cache or binding cache.
- Expression vs statement: StackNode builds statements with output void and does not append the returned string. The code generator must produce side-effecting flow where required. Node.build also caches one-argument generate snippets; do not casually equate isCacheable(false) with no internal caching whatsoever.
- Liveness vs declaration scope: VarNode and PropertyNode use read usage for DCE; AssignNode delegates liveness to its target scope. StackNode analyzes output first, then statements backwards until no new nodes are added; callsFunction protects certain effects. This is not a full interprocedural liveness guarantee.
- Shader address spaces: function local vs private per invocation vs workgroup shared group vs storage resource. The backend can emit module-level private declarations for its top-level vars; nested layout flow has different vars/declarations. Do not infer semantic address space from JS closure identity or generated identifier alone.
- GPU execution: valid generated text is necessary but not sufficient. Check resources, feature limits, pipeline validation, actual backend and readback. A passing codegen test does not imply a GPU test ran.

## Map observed defects to phase boundaries

| Observation | Boundary | Existing evidence |
| --- | --- | --- |
| Void call lost | Generate/statement flow | #35848; 0 -> 4 readback, both native backends and layout calls, physical GPU and software A/B |
| Workgroup declaration missing on second shader | Layout cache / declaration registration | Fork #4; same layout reused, second shader lacked declaration, targeted dependency marking corrected it |
| Shared ordinary VarNode lost write | Liveness / declaration ownership | #35740; pre-DCE invalid shader, post-DCE wrong value in reporter fixture; diagnostic only |
| Explicit scalar private/workgroup | Backend declaration + layout dependency | OSS-004 compute uint feasibility, no public API |

## Diagnostic decision tree

1. Reproduce in a minimal node graph at pinned source; test explicit type and layout inputs. Compare inline vs layout with unchanged input semantics. If native WGSL/GLSL is available, use it as an independent control.
2. Inspect codegen using existing test/unit/tsl/code.js (fragment-only GPU-free helper; mock renderer). If wrong statement/variable/declaration is visible, locate the first stage where information is lost. For compute, use actual GPU harness and capture emitted shader modules.
3. For only-second-shader failures, reuse identical function object across distinct builders on same backend, then fresh-layout and caller-registration controls. Check cache dependencies rather than rebuilding indiscriminately.
4. For missing effects, compare generated code and readback with a canary. Distinguish invalid pipeline, JS failure, wrong output and missing measurement.
5. For performance problems, measure compilation, CPU submission, GPU time and allocations separately; don't use codegen trace timings as benchmarks.
6. Stop at documented evidence. Do not open a speculative PR, disable DCE globally, or expand public API semantics without agreement.

## Transfer to real projects

For Galaxy 3D and portfolio work, first identify the installed Three.js version and actual backend; do not assume TSL/compute is used. Inventory material/shader construction and reuse, asset lifetimes and renderer resource counters. If a real failure exists, use a small fixture extracted from the relevant project and compare exact source versions. Do not modify either personal project during LAB-002.

## Read-only trace exercise

oss-lab-tsl-trace.mjs wraps three NodeBuilder methods in the isolated Node process and calls the existing GPU-free generator. It records stage transitions, nested flow entries/exits and emitted statements, checks inline/layout and native void fixtures on both language builders. Original/candidate source selection is pinned in the fork-only workflow. No graphics device, no claim of GPU execution, no timing benchmark. The native void WGSL input uses the current parser's explicit void convention, not a recommendation for standalone WGSL syntax. Results pending the workflow.
