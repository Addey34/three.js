# Three.js contribution lab — registry, 2026-12-06

Fork-only registry, not an upstream submission. Base ac926522cc6c56dbf89c9d914791da28367b4b31.

| Investigation | Qualified head | Evidence ref | Disposition |
|---|---|---|---|
| OSS-001 opaque comparator | 83c8c40b6501eb73e0439766f1d8fcf1c4c33138 | 45cb5274b20a514bd336e92bfa0833f17209915a | Fork PR #2, frozen |
| OSS-002 void calls | 554193fa0ac496d826c2207480c5ac2822fbe5c7 | 23d36049395a67b4f160c2345b142269621c0e10 | Upstream PR #35848 open, ten successful checks, two conditional skips; no human review at last check |
| OSS-003 workgroup layout cache | 5c270910b88221b49a3298e81b1b132069924283 | c87ee817448ea03161aa4bd5d91893139cad203b | Fork PR #4, frozen |
| OSS-004 explicit scope | 220cc02e458384cde26684645db1498715e2ef47 | feba4d0acfab972fab7a5dfff79c049b62cd6dbc | Compute uint prototype; architectural agreement required |
| Combined qualification | 6d463ee995847f40b975d6119959b5e340454f88 | d2ee17e6490181557e612788019fcd48a7238f95 | Official headless A/B green; headful caveat remains |

## Retained offline evidence

The contributor has been provided a private ZIP snapshot, ThreeJS-contribution-lab-20261206.zip, 9136468 bytes, SHA256 a4496e40a5c1ff0d8b64dcdb36cdf7b00a7847f6a3ebf2b3d3c1702a9424d085. It contains 18 original archives (3 performance, 15 TSL), 34 files total including read-only Python auditors, manifests and actual audit outputs. Raw archives are not committed here. Local re-execution of all 18 archive checks passed. Performance: 44 runs, 1261 arithmetic checks, 969152 heap sample references. TSL: 144 scenario records, 132 shader records, 68 assertion records and 2584 readback entries in matrix/control formats. Six negative controls passed by rejecting altered hash, test tally, assertion value, cache count, readback and scalar declaration. These are counts of recorded checks and observations, including intended failures, not new GPU runs. This is a curated snapshot, not an exhaustive historical archive. Earlier reports of local re-audits should not substitute for these actual retained audit outputs. Keep the Windows raw traces private pending privacy review.

## Next work

No additional upstream PR, comment, or edit until first maintainer feedback and explicit authorization. Preserve qualified heads. Reuse lab for user-observed defects, performance measurements in personal projects, and relevant existing upstream issues. Do not scan for hypothetical defects. Stop when no evidence supports action. Prefer transferable knowledge (shader effects and scopes, resource lifecycle, measurement methodology) over accumulating speculative patches. Before reusing a result, recheck source revisions and limitations. No new public API or broad compiler redesign before maintainer agreement.
