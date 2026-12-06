# TSL shared-variable reproduction — OSS-002

Fork-only experiment from unmodified upstream dev ac926522cc6c56dbf89c9d914791da28367b4b31. Credit [gkjohnson's report #35740](https://github.com/mrdoob/three.js/issues/35740). The reported case is adapted from its minimal reproducer; direct assignment and a layout function returning a value are positive controls, inline closure is exploratory.

This investigation does not change TSL or propose an API. It records actual GPU buffer readback, generated WGSL, compilation messages, validation error scope and actual adapter. The browser-level interception of createShaderModule is for diagnosis only. A successful workflow means the probes completed and controls passed, not that the issue is fixed. The reported case is classified separately. A device, setup or positive-control failure invalidates the run. Linux hosted execution only; no native GPU conclusion yet.

Existing upstream GPU testing helpers (gpu-raw-test-utils.js and gpu-test-utils.js) should be reused for a future permanent regression test if appropriate. This standalone diagnostic rejects fallback and captures shader code, which is not the same purpose as those helpers' soft-skip tests. Do not copy the diagnostic into upstream. No upstream submission authorized.
