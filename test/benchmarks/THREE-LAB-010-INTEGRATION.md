# LAB-010 integration gate

Research-only integration of three separately qualified changes. Do not submit this combined branch upstream.

- Ownership (10 effects): 244d58e0ccd110fe739096b73460fc234dbe196a. Original with the same tests: 181 passed / 10 failed; candidate: 191 passed / 0 failed. Changed JS lint passed. All ten effect source blobs match the multipass research branch.
- Chromatic center: 97a4dc15576ea691d69db40b0abfa928583157ce. Original with the same tests: 162 passed / 2 failed (official failure reporter then threw on a null message); candidate: 164 passed / 0 failed. Physical differential: 56 pages, 24/24 comparisons, including explicit, omitted and null centers. The original omitted/null center failed in a separate diagnostic.
- Bilateral immutable input: 3913e916db4976fed0ca5eaef0c77493affc96f8. Original with the same tests: 161 passed / 2 failed, horizontal edge remains 0/255 on both backends; candidate: 163 passed / 0 failed. Changed JS lint passed. Physical differential: 18 pages, 8/8 comparisons between rendering-only and combined ownership changes, exact image match.
- Physical ownership research: candidate 48 pages / 144 cycles; resize 24 pages / 216 renders; extension 34/48 pairs (bilateral and chromatic failures subsequently isolated); multipass 48 pages / 24 pairs, exact image match. Reported counts are engine counters, not actual process VRAM.
- LAB-009 timing remains inconclusive (14/16 complete blocks, 448 timed samples, high A/A variability); retain the original smaller correction as the review candidate, not the experimental fast path.

This integration uses the exact combined chromatic and bilateral engine blobs from 84f5619b53b325b68c16e9c639d9c207a04118d5. Existing ten-effect engine files are unchanged from the ownership review candidate. The existing ownership test matrix now also covers chromaticAberration and bilateralBlur, and both standalone regression suites are registered. Expected totals: 2056 core passed, one existing TODO; 202 addons passed (161 original + 36 ownership + 3 center + 2 bilateral). GPU QUnit tests may report a passing skip when a backend is unavailable, so the prior physical harnesses remain important.

The combined tree has not yet been executed. This is not a new independent upstream patch. Ownership guarantees cover helper-created RTTs versus explicitly provided resources, not consumers that borrow internal textures beyond their owner's lifetime. Cross-device behavior, long-session memory and arbitrary effect graphs are not established. No upstream submission is authorized by this gate.
