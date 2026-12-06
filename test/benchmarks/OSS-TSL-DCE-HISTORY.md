# Historical TSL DCE comparison

Related [#35740](https://github.com/mrdoob/three.js/issues/35740), reported by gkjohnson; sunag identified the two problems and asked for use cases. This fork-only experiment compares the exact parent of the squash commit introducing [#35640](https://github.com/mrdoob/three.js/pull/35640) with that commit:

- Before: 6246c818834fd19d0c216d3dbc074b6cc9c27896
- After: e99510fffb08fc68b803c793cbeeacd112f81774
- Current diagnostic baseline: ac926522cc6c56dbf89c9d914791da28367b4b31
- Identical 14-case harness: 922999625dcac610d1b83720861a61be2adccb52

Both jobs use independent clean source checkouts and their own pinned npm lockfiles. The three diagnostic files are copied byte-for-byte, source remains untouched, and artifact metadata records revisions and harness hashes. Adapter identity is captured by each case. Historical toolchain differences, if any, are limitations, and a failure of a positive control blocks a claim of clean comparability. A green diagnostic job means controls passed, not that observations are correct. Do not equate an invalid shader's zero buffer with a computed value.

## Current baseline observations

[Run 47613917533](https://github.com/Addey34/three.js/actions/runs/47613917533), artifact 15972283216, reported SHA256 3caca4e3dff2823ae488a24e763d1e9ac6ca8a94b5fda07fe84567f025521343 (archive digest from GitHub metadata, not yet independently checked here). All seven controls matched, including explicit returns and repeated local calls. Shared writes in reported/propertyWrite/sharedVoid/nestedLayout returned 0 instead of 4 without recorded GPU validation errors. SharedRead/propertyRead/sharedRepeated produced GPU errors; their readback zeros are not successful computations. property() did not solve this issue in the tested cases. The void call is absent from emitted main WGSL; nested functions retain calls but omit the write. Read cases emit a function-local value while main references that name.

Expected values in the seven experimental observations represent a proposed shared-variable behavior, not an accepted specification for all TSL scope semantics. The immediate goal is a concise matrix that distinguishes pre-existing scope problems from changes due to DCE. No new API, engine patch, or upstream submission.
