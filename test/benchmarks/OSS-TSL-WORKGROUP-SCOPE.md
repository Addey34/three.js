# OSS-THREE-003: existing workgroup scope and layout cache

Related discussion: https://github.com/mrdoob/three.js/issues/35740. Rechecked open, two comments. Maintainer prefers declaration-site scope; reporter asks for explicit private/workgroup address spaces. No agreed API design.

Source observations at ac926522cc6c56dbf89c9d914791da28367b4b31: WorkgroupInfoNode.generate calls WGSLNodeBuilder.getScopedArray; scopedArrays is a per-builder map, emitted for compute only. NodeBuilder.buildFunctionNode caches layout function code per backend/stage unless marked builder-dependent. Uniform access marks such functions; getScopedArray does not appear to do so. Hypothesis (not yet a confirmed bug): layout functions using only workgroupArray may reuse code without registering required array declarations in a second shader. Existing workgroup tests do not exercise that cache path. Do not equate this with general mutable VarNode scope.

Experiment: two inline positive controls, six observations using fresh layout, reused layout, and neighbor read with caller-declared workgroup array/barrier. Two workgroups of eight, unique per-invocation values, no same-slot concurrent writes; neighbor reads after uniform barrier. Reused layout accesses array only inside function; nonvoid return used, so no dependency on OSS-002 fix. Distinct kernels and output buffers with offsets 1 and 11. Canary 91 for every invocation, record real adapter, shader modules and validation errors. The experiment restores exact upstream src before execution. Green means inline controls pass, not all observations. No engine change or proposed new API.

OSS-002 final focused lint passed at exact PR #3 head in run 47616694337. Its source is restored to upstream for this independent experiment.
