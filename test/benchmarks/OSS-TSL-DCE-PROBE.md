# Diagnostic: disable statement elimination in layout function builds

Not a proposed fix. Parent 661397fb72fbb41094c2b8202017b07fe9c7ec0c. Related issue [#35740](https://github.com/mrdoob/three.js/issues/35740), reported by gkjohnson; maintainer sunag identified DCE and variable-scope concerns.

Baseline reproduction at parent: [run 47613190381](https://github.com/Addey34/three.js/actions/runs/47613190381), archive 15972451282, SHA256 3bdedf5688292557511e828504c404057b93d1de55762f783977a7817950f991, CRC valid. Controls constant/local/pureLayout/localLayout/inlineCapture returned 4; reported returned 0 with no GPU validation error. Actual adapter google/swiftshader, fallback true. Actual baseline WGSL has a private global value and a setValue() body containing only return 0.0; main initializes value to 0 and reads it after setValue(). Inline variant preserves value = 4.0.

This diagnostic changes only StackNode's dead-statement predicate for separately compiled functions. It is intentionally broad and might generate a local shadow variable, extra unused declarations, or an invalid shader. Compare the GPU readback and exact WGSL before drawing conclusions. A successful runner means its positive controls passed, not that any fix is qualified. Preserve normal DCE in the final solution and do not infer scope semantics from this intervention. No upstream submission.
