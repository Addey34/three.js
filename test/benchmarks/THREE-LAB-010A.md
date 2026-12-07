# LAB-010A — Effect texture ownership baseline
Issue #35592 (kvvasuu): implicit convertToTexture RTTNode leaks on effect disposal. No matching open PR found in initial search. Original code: convertToTexture returns existing SampleNode/TextureNode, gets PassNode texture, or creates RTTNode. SMAA and GaussianBlur dispose internal targets/materials but not input; FXAA inherits dispose. Do not blanket-dispose input: caller-provided nodes may be shared. No engine changes. Three effects, two real backends, three ownership modes, three cycles per page (18 pages/54 renders). Implicit mode retains references for explicit cleanup after measurement, explicit mode releases caller-owned RTT after effect, pass mode borrows PassNode texture. Record per-resource identity via renderer.info.memoryMap, counts and bytes, before/after effect and owner release. Readback comparison for implicit versus equivalent explicit path. This is diagnostic; no presumed leak result. Exact baseline source check; no claims about physical VRAM release, bytes are renderer accounting. All unexecuted.
Source comparison against upstream 0f9ea4b144ce62dc49cc1a5be9e97f5b4d5af3d5:
- src/nodes/utils/RTTNode.js: identical (98fea2d60a2376bddf7d233650999fddc3e25989)
- examples/jsm/tsl/display/SMAANode.js: identical (973072a9dada4fa56f80a7e91c3d05f2a97e77de)
- examples/jsm/tsl/display/FXAANode.js: identical (966af3d4a887678820db06ce68b38e4c1d66aa57)
- examples/jsm/tsl/display/GaussianBlurNode.js: identical (33bc33d9677ddd0cf92254a24cf2e74ed052e39b)
- src/renderers/common/RenderPipeline.js: identical (268ddf737e1904df5cc44f9b7fe4b5bc585b58e7)
- src/renderers/common/Info.js: identical (82b7123235901ec0696b838e79dbcc380a982cbe)
