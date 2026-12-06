# Fork-only hardware validation

Not an upstream contribution. The candidate is pinned to f4210a04afaa36ae22bba2c64fa9fa947d4ed60d; baseline ac926522cc6c56dbf89c9d914791da28367b4b31. Use a fresh clone of this branch (not a shallow clone: both commit objects are required). Node.js 26 matches the project's CI.

## Run on a physical GPU (Windows PowerShell)

```powershell
git clone --config core.autocrlf=false --single-branch --branch experiment/render-sort-hardware https://github.com/Addey34/three.js.git three-sort-hardware
Set-Location three-sort-hardware
npm.cmd ci
node test/benchmarks/oss-sort-hardware.mjs --preflight
node test/benchmarks/oss-sort-hardware.mjs
```

Existing checkout: run `git pull --ff-only` rather than cloning or installing dependencies again. The preflight accepts LF or CRLF checkouts while verifying all other source content against the pinned commit. Both builds use the pinned LF sources, and the original working-tree bytes are restored in finally.

Keep Chrome's windows visible, avoid competing GPU/CPU workloads, and do not interact with the benchmark windows. The output directory must not already exist. The script refuses a dirty tracked checkout, checks adapter consistency across runs, stops on device loss or uncaptured GPU errors, and records only relevant GPU device metadata rather than Chrome's command line or complete system information. The 600-frame measurement duration depends on display refresh rate and load; it is not guaranteed to be 10 seconds. For a direct comparison with the previous 60 Hz campaign, prefer a 60 Hz display setting if convenient, and keep it constant across runs. The script starts a loopback-only server, builds both revisions from the same checkout (temporarily replaces only RenderList.js and restores it in finally), requires actual WebGPU, records adapter identity and Chrome system GPU metadata, rejects known software adapters, and runs matched workloads in separate browser processes. It measures CPU submission, GC and sampled allocations in separate phases. The adapter identity must still be reviewed to confirm physical GPU use; the software-name filter is not exhaustive.

Results: `oss-hardware-results/` (summary.json, results.json, compressed traces and heap profiles). After the benchmark, zip this directory if sharing evidence: `Compress-Archive -Path oss-hardware-results\* -DestinationPath oss-hardware-results.zip`. A successful summary is not by itself a publication approval. Do not send upstream before review. No self-hosted Actions runner is needed. The lab has no automatic workflow on this branch. Syntax checked only; real hardware execution pending.
