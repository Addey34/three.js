// Fork-only experiment. Not intended for an upstream pull request.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import puppeteer from 'puppeteer';

const ref = 'ac926522cc6c56dbf89c9d914791da28367b4b31';
const candidateRef = 'f4210a04afaa36ae22bba2c64fa9fa947d4ed60d';
const file = 'src/renderers/common/RenderList.js';
const original = execFileSync('git', ['show', ref + ':' + file], { encoding: 'utf8' });
// Git may check out text as CRLF on Windows even with autocrlf=false.
const workingBytes = await readFile(file);
const candidate = execFileSync('git', ['show', candidateRef + ':' + file], { encoding: 'utf8' });
const normalizeEol = text => text.replace(/\r\n/g, '\n');
assert(normalizeEol(workingBytes.toString('utf8')) === candidate,
  'Working RenderList differs from pinned candidate beyond CRLF/LF normalization');
assert.equal(original.split('return a.z - b.z;').length, 2);
assert.equal(candidate, original.replace('return a.z - b.z;', 'return a.z < b.z ? - 1 : a.z > b.z ? 1 : a.z - b.z;'));

assert.equal(execFileSync('git', ['status','--porcelain','--untracked-files=no'], {encoding:'utf8'}).trim(), '', 'Use a clean dedicated checkout');
console.log('PREFLIGHT_OK '+JSON.stringify({node:process.version,platform:process.platform,checkoutEol:workingBytes.includes(13)?'CRLF or mixed':'LF',ref,candidateRef}));
if (process.argv.includes('--preflight')) process.exit(0);
const out = resolve('oss-hardware-results');
await mkdir(out); // Fail rather than mix previous and current evidence.
const root = await mkdtemp(join(tmpdir(), 'oss-sort-'));
const results = [];
let server;
try {
  for (const [mode, source] of [['baseline', original], ['candidate', candidate]]) {
    await writeFile(file, source);
    execFileSync(process.execPath, [resolve('node_modules/rollup/dist/bin/rollup'), '-c', 'utils/build/rollup.config.js'], { stdio: 'inherit' });
    await cp('build', join(root, mode), { recursive: true });
  }
  await writeFile(file, candidate);
  server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<!doctype html><meta charset="utf-8"><title>Sort benchmark</title>');
        return;
      }
      const path = resolve(root, '.' + url.pathname);
      if (!path.startsWith(root + sep) || !path.endsWith('.js')) { res.writeHead(404); res.end(); return; }
      const data = await readFile(path);
      res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
      res.end(data);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const scenarios = [
    { name: 'standard-dynamic', objects: 1000, dynamic: true, order: ['baseline','candidate','candidate','baseline'] },
    { name: 'large-static', objects: 3000, dynamic: false, order: ['candidate','baseline','baseline','candidate'] },
    { name: 'large-dynamic', objects: 3000, dynamic: true, order: ['baseline','candidate','candidate','baseline'] }
  ];
  const order = scenarios.flatMap(({order,...scenario}) => order.map(mode => ({mode,scenario})));
  for (const [index, {mode,scenario}] of order.entries()) {
    const browser = await puppeteer.launch({
      headless: false,
      // Native browser defaults: no software Vulkan override and no disabled sandbox.
      args: [],
      defaultViewport: { width: 640, height: 360 }
    });
    try {
      const systemSession = await browser.target().createCDPSession();
      const systemInfo = await systemSession.send('SystemInfo.getInfo');
      const gpuDevices = systemInfo.gpu.devices.map(({vendorId,deviceId,vendorString,deviceString,driverVendor,driverVersion})=>({vendorId,deviceId,vendorString,deviceString,driverVendor,driverVersion}));
      await systemSession.detach();
      const page = await browser.newPage();
      const pageErrors = [];
      page.on('pageerror', e => pageErrors.push(String(e)));
      await page.goto(origin, { waitUntil: 'load' });
      const metadata = await page.evaluate(async ({mode,scenario}) => {
        const THREE = await import('/' + mode + '/three.webgpu.js');
        const renderer = new THREE.WebGPURenderer({ antialias: false, powerPreference: 'high-performance' });
        renderer.setPixelRatio(1);
        renderer.setSize(320, 180);
        document.body.appendChild(renderer.domElement);
        await renderer.init();
        if (!renderer.backend.isWebGPUBackend) throw Error('WebGPU fallback: benchmark invalid');
        const info = renderer.backend.device.adapterInfo;
        if (!info) throw Error('Cannot identify actual WebGPU device adapter');
        const adapter = Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,info[k] ?? null]));
        if (adapter.isFallbackAdapter === true || /swiftshader|llvmpipe|lavapipe|software rasterizer|warp|basic render driver/i.test(JSON.stringify(adapter))) throw Error('Software adapter: '+JSON.stringify(adapter));
        if (![adapter.vendor,adapter.architecture,adapter.description].some(Boolean)) throw Error('Adapter identity unavailable');
        let deviceError = null;
        renderer.backend.device.lost.then(info=>{deviceError='Device lost: '+info.reason+' '+info.message;});
        renderer.backend.device.addEventListener('uncapturederror',event=>{deviceError=String(event.error);});
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(50, 320 / 180, 0.1, 200);
        const geometry = new THREE.BoxGeometry(0.65, 0.65, 0.65);
        const material = new THREE.MeshBasicMaterial({ color: 0x4488cc });
        let seed = 123456789;
        const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
        for (let i = 0; i < scenario.objects; i++) {
          const mesh = new THREE.Mesh(geometry, material);
          mesh.position.set((random() - 0.5) * 24, (random() - 0.5) * 24, (random() - 0.5) * 24);
          mesh.frustumCulled = false;
          scene.add(mesh);
        }
        renderer.info.autoReset = false;
        let frame = 0;
        let minDrawCalls = Infinity, maxDrawCalls = 0;
        let minTriangles = Infinity, maxTriangles = 0;
        const tick = async () => {
          if (deviceError) throw Error(deviceError);
          if (document.visibilityState !== 'visible') throw Error('Benchmark window is not visible');
          await new Promise(resolve => requestAnimationFrame(resolve));
          const angle = scenario.dynamic ? frame * 0.009 : 0.5;
          frame++;
          camera.position.set(Math.sin(angle) * 48, 10, Math.cos(angle) * 48);
          camera.lookAt(0, 0, 0);
          renderer.info.reset();
          const t = performance.now();
          renderer.render(scene, camera);
          const submissionMs = performance.now() - t;
          const { drawCalls, triangles, frameCalls } = renderer.info.render;
          if (drawCalls < scenario.objects || triangles < scenario.objects * 12 || frameCalls < 1) {
            throw Error('Invalid frame ' + frame + ': ' + JSON.stringify({ drawCalls, triangles, frameCalls }));
          }
          minDrawCalls = Math.min(minDrawCalls, drawCalls);
          maxDrawCalls = Math.max(maxDrawCalls, drawCalls);
          minTriangles = Math.min(minTriangles, triangles);
          maxTriangles = Math.max(maxTriangles, triangles);
          return submissionMs;
        };
        for (let i = 0; i < 120; i++) await tick();
        await renderer.backend.device.queue.onSubmittedWorkDone();
        const count = renderer.info.render.drawCalls;
        if (!(count >= scenario.objects)) throw Error('Unexpected draw-call count: ' + count);
        window.runSortExperiment = async (label) => {
          const frames = 600, times = new Float64Array(frames);
          frame = 120;
          minDrawCalls = Infinity; maxDrawCalls = 0;
          minTriangles = Infinity; maxTriangles = 0;
          performance.mark(label + '-start');
          const start = performance.now();
          for (let i = 0; i < frames; i++) times[i] = await tick();
          const elapsedMs = performance.now() - start;
          performance.mark(label + '-end');
          await renderer.backend.device.queue.onSubmittedWorkDone();
          if (deviceError) throw Error(deviceError);
          return { frames, elapsedMs, submissionMs: Array.from(times), drawCalls: minDrawCalls, maxDrawCalls, minTriangles, maxTriangles };
        };
        return { revision: THREE.REVISION, backend: 'WebGPU', adapter, userAgent: navigator.userAgent, drawCalls: count };
      }, {mode,scenario});
      if (results.length) assert.deepEqual(metadata.adapter, results[0].metadata.adapter, 'Adapter changed during campaign');
      const tracePath = join(out, String(index) + '-' + mode + '.json');
      await page.tracing.start({ path: tracePath, categories: ['devtools.timeline', 'v8', 'blink.user_timing'] });
      let sample;
      try { sample = await page.evaluate(() => window.runSortExperiment('oss-sort')); }
      finally { await page.tracing.stop(); }
      assert.equal(pageErrors.length, 0, pageErrors.join('\n'));
      assert(sample.drawCalls >= scenario.objects && sample.minTriangles >= scenario.objects * 12);
      assert.equal(sample.submissionMs.length, 600);
      assert(sample.submissionMs.every(t => Number.isFinite(t) && t >= 0));
      console.log(JSON.stringify({ mode, index, frameValidation: { minDrawCalls: sample.drawCalls, maxDrawCalls: sample.maxDrawCalls, minTriangles: sample.minTriangles, maxTriangles: sample.maxTriangles }, elapsedMs: sample.elapsedMs }));
      const bytes = await readFile(tracePath);
      const trace = JSON.parse(bytes.toString('utf8'));
      const events = Array.isArray(trace) ? trace : trace.traceEvents;
      assert(Array.isArray(events), 'Invalid trace event array');
      const starts = events.filter(e => e.name === 'oss-sort-start');
      const ends = events.filter(e => e.name === 'oss-sort-end');
      assert.equal(starts.length, 1);
      assert.equal(ends.length, 1);
      const a = starts[0], b = ends[0];
      assert(a.pid === b.pid && a.tid === b.tid && a.ts < b.ts);
      const gc = {};
      for (const name of ['MinorGC', 'MajorGC']) {
        const relevant = events.filter(e => e.name === name && e.ph === 'X' && e.pid === a.pid && e.tid === a.tid && e.ts >= a.ts && e.ts < b.ts);
        gc[name] = { count: relevant.length, durationMs: relevant.reduce((s, e) => s + (e.dur || 0), 0) / 1000 };
      }
      // Profile allocations in a separate phase, not during the timing trace.
      const client = await page.createCDPSession();
      await client.send('HeapProfiler.enable');
      const samplingInterval = 8192;
      await client.send('HeapProfiler.startSampling', {
        samplingInterval,
        includeObjectsCollectedByMajorGC: true,
        includeObjectsCollectedByMinorGC: true
      });
      let profile, profileSample;
      try { profileSample = await page.evaluate(() => window.runSortExperiment('oss-heap')); }
      finally { ({profile} = await client.send('HeapProfiler.stopSampling')); await client.detach(); }
      assert.equal(profileSample.drawCalls, sample.drawCalls);
      assert.equal(profileSample.maxDrawCalls, sample.maxDrawCalls);
      assert.equal(profileSample.minTriangles, sample.minTriangles);
      assert.equal(profileSample.maxTriangles, sample.maxTriangles);
      assert.equal(pageErrors.length, 0, pageErrors.join('\n'));
      const profileNodes = [];
      let totalEstimatedBytes = 0, comparatorSelfBytes = 0, comparatorInclusiveBytes = 0, sortInclusiveBytes = 0;
      let comparatorNodes = 0, sortNodes = 0;
      function visit(node, inComparator = false, inSort = false) {
        const { functionName, url, lineNumber } = node.callFrame;
        const engine = url.endsWith('/' + mode + '/three.webgpu.js');
        const comparator = engine && functionName === 'painterSortStable';
        const sort = engine && functionName === 'sort';
        if (comparator) comparatorNodes++;
        if (sort) sortNodes++;
        const size = node.selfSize;
        assert(Number.isFinite(size) && size >= 0);
        totalEstimatedBytes += size;
        if (comparator) comparatorSelfBytes += size;
        if (comparator || inComparator) comparatorInclusiveBytes += size;
        if (sort || inSort) sortInclusiveBytes += size;
        if (size > 0) profileNodes.push({functionName,url,lineNumber,selfSize:size});
        for (const child of node.children || []) visit(child, inComparator || comparator, inSort || sort);
      }
      visit(profile.head);
      assert(totalEstimatedBytes > 0 && profile.samples.length > 0, 'Empty allocation profile');
      const allocation = { samplingInterval, frames: profileSample.frames, sampleCount: profile.samples.length,
        totalEstimatedBytes, comparatorSelfBytes, comparatorInclusiveBytes, sortInclusiveBytes, comparatorNodes, sortNodes,
        topSelfNodes: profileNodes.sort((a,b)=>b.selfSize-a.selfSize).slice(0,12) };
      await writeFile(join(out, String(index)+'-'+mode+'.heapprofile.json.gz'), gzipSync(JSON.stringify(profile)));
      const sorted = sample.submissionMs.slice().sort((a,b) => a-b);
      const mid = sorted.length / 2;
      const result = { mode, index, scenario, metadata, gpuDevices, ...sample, allocation, medianSubmissionMs: (sorted[mid - 1] + sorted[mid]) / 2, p95SubmissionMs: sorted[Math.ceil(sorted.length * 0.95) - 1], gc };
      results.push(result);
      await writeFile(tracePath + '.gz', gzipSync(bytes));
      await rm(tracePath);
      await writeFile(join(out, 'results.json'), JSON.stringify({ ref, candidateRef, experimentRef: execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(), environment: 'Local native WebGPU; adapter identity recorded per run', results }, null, 2));
      console.log('OSS_SORT_RUN ' + JSON.stringify({ mode, index, scenario, frames: sample.frames, elapsedMs: sample.elapsedMs, drawCalls: sample.drawCalls, maxDrawCalls: sample.maxDrawCalls, minTriangles: sample.minTriangles, maxTriangles: sample.maxTriangles, medianSubmissionMs: result.medianSubmissionMs, p95SubmissionMs: result.p95SubmissionMs, gc, allocation, metadata }));
    } finally { await browser.close(); }
  }
  assert.equal(results.length, order.length);
  const median = values => {
    const a=values.slice().sort((x,y)=>x-y);
    return (a[(a.length-1)>>1]+a[a.length>>1])/2;
  };
  const summary = {};
  for (const scenario of scenarios) {
    const rows = results.filter(r=>r.scenario.name===scenario.name);
    for (const r of rows) {
      for (const key of ['drawCalls','maxDrawCalls','minTriangles','maxTriangles']) assert.equal(r[key],rows[0][key]);
    }
    const group = {};
    for (const mode of ['baseline','candidate']) {
      const runs=rows.filter(r=>r.mode===mode);
      group[mode] = {
        runs:runs.length, frames:runs.reduce((n,r)=>n+r.frames,0),
        medianOfRunMedians:median(runs.map(r=>r.medianSubmissionMs)),
        runMedianRange:[Math.min(...runs.map(r=>r.medianSubmissionMs)),Math.max(...runs.map(r=>r.medianSubmissionMs))],
        medianOfRunP95:median(runs.map(r=>r.p95SubmissionMs)),
        totalElapsedMs:runs.reduce((n,r)=>n+r.elapsedMs,0),
        minorGC:runs.reduce((n,r)=>n+r.gc.MinorGC.count,0),
        majorGC:runs.reduce((n,r)=>n+r.gc.MajorGC.count,0),
        medianTotalEstimatedBytesPerFrame:median(runs.map(r=>r.allocation.totalEstimatedBytes/r.allocation.frames)),
        medianComparatorEstimatedBytesPerFrame:median(runs.map(r=>r.allocation.comparatorInclusiveBytes/r.allocation.frames)),
        medianSortEstimatedBytesPerFrame:median(runs.map(r=>r.allocation.sortInclusiveBytes/r.allocation.frames)),
        comparatorNodes:runs.map(r=>r.allocation.comparatorNodes),
        sortNodes:runs.map(r=>r.allocation.sortNodes)
      };
    }
    summary[scenario.name]=group;
  }
  console.log('OSS_SORT_HARDWARE_SUMMARY '+JSON.stringify(summary));
  await writeFile(join(out,'summary.json'),JSON.stringify(summary,null,2));
} finally {
  await writeFile(file, workingBytes);
  if (server) await new Promise(resolve => server.close(resolve));
  await rm(root, { recursive: true, force: true });
}
