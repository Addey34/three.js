# LAB-011A — PassNode temporal attachment lifetime

Diagnostic only. Engine source unchanged from ac926522cc6c56dbf89c9d914791da28367b4b31. PassNode's dispose delegates to the current render target; its current/previous attachments alternate, and render-target color textures do not have individual disposal listeners in Textures. Current upstream PassNode has the same blob c134a172e6d2ff8f22bece0ed90715e8a55c0434. This is a hypothesis, not a confirmed leak.

The physical harness runs no-history, color-history, depth-history and combined-history controls on native WebGPU and forced modern WebGL. Each page recreates the pass three times with 2, 3 and 4 frames, verifies actual current-frame pixels and ping-pong identity, requires both history textures to have been tracked before disposal, then captures remaining texture IDs and counts. Pass objects are retained intentionally to exclude nondeterministic garbage collection; this measures deterministic explicit disposal only. A non-history control must clean up completely. No assertion presumes a leak in history cases.

Only current-frame color is sampled; this is not a temporal image-correctness or resize test. No upstream submission. No test has yet run on the new harness. Results are saved per completed page; use a new result directory or preserve the previous one before retry.
