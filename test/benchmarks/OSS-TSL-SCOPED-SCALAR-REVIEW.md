# OSS-THREE-004 — Explicit shader address spaces: feasibility and design review

Status: PROTOTYPE_FEASIBILITY_PASS / MAINTAINER_DESIGN_DECISION_REQUIRED. No upstream submission. Related issue [#35740](https://github.com/mrdoob/three.js/issues/35740), reporter gkjohnson and maintainer sunag. The ordinary toVar capture defect remains unresolved. This proposal is not an implemented public API.

## Evidence at pinned revisions

- Official source ac926522cc6c56dbf89c9d914791da28367b4b31, independent workgroup cache candidate 5c270910b88221b49a3298e81b1b132069924283 (fork draft #4).
- [Private array A/B](https://github.com/Addey34/three.js/actions/runs/47618363216), harness 357ffe027ad37d73b938d62773ba29ff0d54d7b6: original 7/10 MATCH (two GPU_ERROR, one WRONG_VALUE); cache candidate 8/10 MATCH (one GPU_ERROR, one WRONG_VALUE). Only second layout-only private array case changes. Native WGSL, explicit parameter/return and caller-registered private array controls pass on both. Ordinary VarNode first shader unresolved identifier, second shader shadowed variable and returned zeros on both. This is a separate fixture from the original #35740 example; historical DCE reproduction in previous experiments remains distinct.
- [Scalar prototype](https://github.com/Addey34/three.js/actions/runs/47618699945), head 220cc02e458384cde26684645db1498715e2ef47: 12/12 MATCH, 192 invocations and 576 checked output/old-value/witness elements, no GPU errors, losses or browser warnings/errors. Two scalar private kernels and two scalar workgroup kernels, distinct offsets, reused separately laid-out functions. Private values 1..16 and 11..26; workgroup values 1 and 9 (each repeated 8 times), then 11 and 19. One writer per group, barrier before readers. Old value checks for workgroup mode include zero-filled unwritten slots; do not claim every invocation executed the setter. Exactly one scalar declaration in each tested scalar shader, no indexing of scalar. The remaining eight cases are reference/array controls. Hosted Chromium Google SwiftShader software WebGPU; no physical GPU or cross-browser claim.

Independent container audit on 2026-12-06: Python hashlib and zipfile CRC; 32 distinct mode/offset records across the three archives, 1536 result/old-value/witness entries checked, expected outputs recomputed from mode and offset, classifications recalculated, four scalar declaration checks repeated. Three archives match SHA256 metadata:

| Artifact | SHA256 |
| --- | --- |
| 15974935054 | c3b86c98a1a15b6d195c2ea4217890f2a34d2461ae9bd98c3f8e0fac17e72889 |
| 15974910499 | eaa26e65ddf68e3ed7fa1bcc999b604c98102805b9068a1b7bc4394e15bf1a69 |
| 15974632289 | 06a6972183bf6fde8af0df9d7202c5515eba9e4148e03f148597b5e020ff2667 |

## Design alternatives (discussion only)

A. Explicit declaration node/factory (preferred starting point): illustrative syntax scopedVar('uint', 'private') or scopedVar('uint', 'workgroup'). Declare a module-scope storage location; assignment is a separate executable statement. Do not overload VarNode.global, which controls internal caching rather than language address space. Reuse scoped declaration registration and builder-dependent layout cache policy, with stage-aware identity, collision handling and explicit validation. This is conceptually simpler than attaching an initializer expression to a global declaration.

B. Method chaining .toGlobal('private') as requested by reporter: ergonomic but ambiguous initialization/lifetime when invoked inside a function or conditional. A runtime expression cannot generally be emitted as a module-scope WGSL initializer. Need explicit policy distinguishing creation, legal constant initializer and executable assignment. Do not silently relocate arbitrary expressions or promise that workgroup initialization is per invocation. Decide semantics first.

C. Automatic declaration-site inference for existing .toVar(): addresses maintainer's preferred existing semantics but requires representing lexical ownership despite deferred graph construction and layout function compilation order; also requires DCE to account for interprocedural writes/reads and captured variables. Larger compatibility risk. Independent from A/B; a new explicit API must not be presented as fixing this regression.

## Recommended contract for discussion

Start with WebGPU compute, zero-initialized scalar private/workgroup declarations, explicit writes. Preserve existing .toVar(), property(), workgroupArray(), storage, uniforms and varyings. In a future production implementation, support valid types with defined initialization, generate names via collision-safe declaration registry, ensure per-stage declarations and backend-specific diagnostics. Private module scope belongs to each invocation; workgroup is shared by group and requires caller-managed synchronization and race-free writes/atomics. Workgroup cannot be used in graphics stages or GLSL fallback. Private can be considered for vertex/fragment and GLSL in a later scope only after a defined compatibility contract. Do not silently translate workgroup memory into storage or private memory. Preserve ordinary DCE and caches; explicit shared writes must be conservatively treated as side effects until correct interprocedural analysis is available. The prototype uses an internal null count sentinel and a test-only node; neither is an endorsed production design. No exported factory or new API in the prototype.

Decision questions: Is explicit declaration a separate node or chaining extension? Which scopes/stages/types are required in first delivery? What initializer semantics and diagnostics are expected? Is implicit VarNode repair a separate patch? Are maintainers comfortable using existing per-builder cache mechanism for scoped resources? Ask before broad implementation.

## Stopping rule

Feasibility demonstrated; no more speculative implementation before semantic review. Present concise evidence and a minimal native WGSL reference workaround (already tested in the A/B harness). If maintainers prefer explicit declaration, produce a small implementation and permanent tests for types, names, DCE write-only effects, nested/repeated functions, stage legality, synchronization, cache reuse and cross-backend expectations. If they prefer lexical inference, investigate scope ownership and interprocedural DCE separately. Both designs must be personally reviewed and tested by contributor before upstream publication. No public comment, merge or PR submission authorized here.

OSS-003 independently closed: official CI run 47617685068 all six jobs, 570 distinct screenshot comparisons accepted, 2058 unit / 161 addon tests, focused lint, exact A/B, read-size passed; Bot startup_failure separate. See experiment/tsl-workgroup-evidence at c87ee817448ea03161aa4bd5d91893139cad203b.