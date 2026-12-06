# TSL function side effects investigation

Fork-only diagnostic, related to [#35740](https://github.com/mrdoob/three.js/issues/35740), reported by gkjohnson. The maintainer sunag identified the DCE regression and layout variable scope problem and requested more use cases. Baseline ac926522cc6c56dbf89c9d914791da28367b4b31. No engine patch.

The runner exercises actual GPU compute and reads back a float, records actual adapter metadata, console errors and emitted shader source via a diagnostic shader-module hook. Four positive controls must return 4; inline capture and reported layout capture are observations, not expected successes. A green diagnostic job means controls passed, not that the bug was fixed. Each case uses a new browser. Hosted WebGPU can be software SwiftShader; adapter is measured, not inferred. The reported case retains the original declaration and call placement: shared variable and layout function declared outside the compute function; function invocation and variable read inside it. The diagnostic adds adapter checks and shader-module capture. Other cases intentionally vary scope or layout.

Use the existing QUnit GPU helpers for permanent regression tests once the behavior and intended contract are established. Do not change TSL scope semantics or add API without maintainer input. Do not post upstream automatically.
