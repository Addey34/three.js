# LAB-005 — Transfer to Galaxy 3D: legacy resource ownership

Read-only review of Galaxy 3D main a493561c2f0bb61921c4f43637162de802c4c104; lockfile pins Three.js 0.176.0. No modifications to Galaxy 3D, no dependency upgrade, no new upstream PR.

## Provenance and source observations

- [TextureSystem.ts:86](https://github.com/Addey34/galaxy-3d/blob/a493561c2f0bb61921c4f43637162de802c4c104/src/components/systems/TextureSystem.ts#L86): bounded LRU map (64 entries), intentionally does not dispose on eviction. This bounds map entries, not necessarily every live GPU resource.
- [TextureSystem.ts:112](https://github.com/Addey34/galaxy-3d/blob/a493561c2f0bb61921c4f43637162de802c4c104/src/components/systems/TextureSystem.ts#L112): bitmap source closes on texture dispose. Hardware-only decode path determined by renderer kind. The software renderer ordinarily takes the image-loader route.
- [TextureSystem.ts:255](https://github.com/Addey34/galaxy-3d/blob/a493561c2f0bb61921c4f43637162de802c4c104/src/components/systems/TextureSystem.ts#L255): shared texture objects by full path, deduplicated pending requests, immediate initTexture when renderer available.
- [TextureSystem.ts:485](https://github.com/Addey34/galaxy-3d/blob/a493561c2f0bb61921c4f43637162de802c4c104/src/components/systems/TextureSystem.ts#L485): releaseCachedTexture removes matching entries and calls dispose. No general reference count in this method.
- [CelestialObject.ts:435](https://github.com/Addey34/galaxy-3d/blob/a493561c2f0bb61921c4f43637162de802c4c104/src/components/celestial/CelestialObject.ts#L435): discard checks current applied texture for its layer; applying new tier changes layer and refreshes other bindings before releasing previous. Other call sites cover real clouds and ring stale variants.
- [CelestialObject.ts:2376](https://github.com/Addey34/galaxy-3d/blob/a493561c2f0bb61921c4f43637162de802c4c104/src/components/celestial/CelestialObject.ts#L2376): explicit ownership rule, shared textures detached but not disposed by mesh; comment acknowledges ref counting required if future dynamic recreation of bodies. Surface geometries held for reuse and disposed at teardown; draped model uses layer material, not disposed with model.
- [shapeModelLoader.ts](https://github.com/Addey34/galaxy-3d/blob/a493561c2f0bb61921c4f43637162de802c4c104/src/components/celestial/shapeModelLoader.ts): two simultaneous loads, priority queue, lazy reader and fallback. Existing tests cover scheduling and texture LOD races.

## Hypothesis and experiment

If a shared texture is still referenced when releaseCachedTexture disposes it, a conventional image source may be reuploaded, but a closed bitmap cannot supply the same pixels. This is a risk at an ownership boundary, not a confirmed Galaxy bug: no proof that an active Galaxy call site actually releases an in-use shared texture. LRU eviction and release are intentionally different. Do not equate cache entry limits with VRAM.

Use npm package three@0.176.0 verified against exact SHA-512 lockfile integrity, isolated in uncommitted oss-legacy-r176 directory. Existing lab server and browser runner. Three cases: safe shared ImageBitmap ownership with four repeated cycles, premature DataTexture disposal as a reupload control, premature ImageBitmap disposal as an intentional invalid-ownership control. Explicit bitmap source even in software browser; not evidence of Galaxy hardware decode behavior. Use real WebGL2 context (software renderer), pixel witnesses and renderer counters. Do not assert specific invalid bitmap rendering behavior across drivers. Strict gates for correct lifecycle, data control and source closure; record actual outcome.

## Transfer decision

If experiment qualifies, hand off to Galaxy CTO: inspect aliases in asset manifests, cross-layer usage of identical texture identity, in-flight deduplication and release ordering under navigation/LOD. First prove an actual app path and then create focused regression test; do not introduce a sweeping reference-count system or change cache policy without evidence. Reuse existing GPU ledger and measure-perf; fixed scenario, A/A then A/B only for actual defect. No performance gain or production regression claim from isolated fixture.

## First run: infrastructure failure

Run 47625893768 failed before installation or browser execution: the shallow checkout did not contain baseline commit ac926522cc6c56dbf89c9d914791da28367b4b31 (fatal: bad object, exit 128). The source tree object was independently compared via GitHub Git tree metadata for the baseline and experiment head; both equal e31f161669ca8bb9d6b706c3a831ef8a571a16ab. Replace the historical commit diff guard with an exact HEAD:src tree object comparison. This preserves the source identity gate without fetching history. No test outcome exists for the failed run. All experiment fixtures and assertions unchanged.
