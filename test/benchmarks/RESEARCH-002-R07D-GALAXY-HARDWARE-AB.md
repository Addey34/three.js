# R07D — Local physical GPU A/A and A/B
Status: protocol implemented, physical GPU measurement not performed. R07C run 47630743268 pending at authoring.
Use a fresh detached disposable Galaxy worktree for each mode at a493561c2f0bb61921c4f43637162de802c4c104. No changes to the Galaxy remote. Same application, same asset origins and Vite settings, one selection implementation per render. Both add the same lightweight timer/counter wrapper. No dual selection or result verification in the timing path: R07C supplies semantic qualification. Selection timer includes algorithm + its callbacks; frame timing includes all app work. Existing measure-perf.mjs is copied temporarily next to itself and extended only to collect probe samples/altitude/painted; runner uses real D3D11 path unless --software. All raw results retained, incomplete runs fail. No automatic adoption or thresholds: first calibrate A/A on same GPU, then compare A/B medians, p95, blocked time, driver ledger, actual selection counts and final altitude/painted values. Different endpoints or unequal final scene state make results non-comparable. External assets still live; log network issues and rerun whole paired campaign if appropriate; do not silently discard individual slow results. The 20k sample cap applies to detailed samples, totals remain complete. This protocol is descriptive, not isolated GPU execution timing. No hardware claim from hosted runners.

## Windows PowerShell (from a folder containing separate clones of the two public repositories)
```powershell
$lab = (Resolve-Path .\three.js).Path
$gal = (Resolve-Path .\galaxy-3d).Path
$rev = 'a493561c2f0bb61921c4f43637162de802c4c104'
git -C $lab fetch origin experiment/research-002-galaxy-hardware-ab
# Use a clean dedicated fork checkout, or a separate worktree of this ref.
git -C $lab switch --detach FETCH_HEAD
git -C $gal worktree add --detach (Join-Path (Get-Location).Path 'gal-r07-a') $rev
git -C $gal worktree add --detach (Join-Path (Get-Location).Path 'gal-r07-b') $rev
# Resolve actual worktree locations reported by git; use absolute paths below.
$a = (Resolve-Path .\gal-r07-a).Path
$b = (Resolve-Path .\gal-r07-b).Path
node "$lab/test/benchmarks/oss-research-galaxy-ab-prepare.mjs" $a baseline
node "$lab/test/benchmarks/oss-research-galaxy-ab-prepare.mjs" $b heap
$env:VITE_ASSET_ORIGIN = 'https://galaxy-data.adrianguichard.dev'
$env:VITE_STATIC_ORIGIN = 'https://galaxy-static.galaxy-3d.workers.dev'
pnpm --dir $a install --frozen-lockfile
pnpm --dir $b install --frozen-lockfile
pnpm --dir $a exec playwright install chromium
pnpm --dir $a exec vite build
pnpm --dir $b exec vite build
# Start previews in two separate terminals (leave running):
pnpm --dir $a exec vite preview --port 4301 --strictPort
pnpm --dir $b exec vite preview --port 4302 --strictPort
# Third terminal, same $lab/$a values:
node "$lab/test/benchmarks/oss-research-galaxy-ab-runner.mjs" --galaxy $a --origin-a http://127.0.0.1:4301 --origin-b http://127.0.0.1:4301 --kind aa --rounds 4 --out r07d-aa
node "$lab/test/benchmarks/oss-research-galaxy-ab-runner.mjs" --galaxy $a --origin-a http://127.0.0.1:4301 --origin-b http://127.0.0.1:4302 --kind ab --rounds 4 --out r07d-ab
```
Run sequentially with no concurrent GPU-heavy tasks. Node 22 and pnpm 10.34.5 as used by Galaxy CI. Each command must succeed before proceeding. Use separate disposable worktrees; leave reports for review. Do not remove or force-clean user's existing worktree. No automatic cleanup of prepared worktrees.
