import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {cpus,platform,release,arch} from 'node:os';
import {createHash} from 'node:crypto';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
process.chdir(root);
const args=process.argv.slice(2),prepareOnly=args.includes('--prepare-only');
const vendor=args.find(a=>a.startsWith('--expect-vendor='))?.split('=')[1]??'nvidia';
assert(args.every(a=>a==='--prepare-only'||/^--expect-vendor=[a-zA-Z0-9._-]+$/.test(a)),'Unknown argument');
assert(vendor,'Expected GPU vendor required');
const git=(...a)=>execFileSync('git',a,{cwd:root,encoding:'utf8'}).trim();
const pinned='a7251e561fc789407bfdf9cbb153d758b5901af9',original='ac926522cc6c56dbf89c9d914791da28367b4b31';
const source='src/renderers/webgpu/utils/WebGPUAttributeUtils.js',folder=dirname(source);
const head=git('rev-parse','HEAD');
assert.equal(git('rev-parse','--abbrev-ref','HEAD'),'HEAD','Run only in a dedicated detached checkout');
assert.equal(git('status','--porcelain'),'','Worktree must be clean');
assert.equal(git('rev-parse','HEAD:src'),git('rev-parse',pinned+':src'),'Engine subtree differs from the qualified reference');
assert.equal(Number(process.versions.node.split('.')[0]),26,'Use Node 26, matching hosted qualification');
const out='oss-lab006-hardware-results';
const generated=['lab006-baseline','lab006-v3','lab006-v4'].map(x=>folder+'/WebGPUAttributeUtils.'+x+'.js');
const reports=['oss-lab006-strategy-results','oss-lab006-hybrid-readback-results'];
for(const p of [out,...generated,...reports])assert(!existsSync(p),'Refusing to overwrite '+p);
if(!prepareOnly)assert(existsSync('node_modules/puppeteer/package.json'),'Run npm ci first');
mkdirSync(out);
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const manifest={schema:1,head,reference:pinned,original,sourceTree:git('rev-parse','HEAD:src'),node:process.version,platform:platform(),release:release(),arch:arch(),cpu:cpus()[0]?.model,expectedVendor:vendor,prepareOnly,started:new Date().toISOString(),steps:[],status:'STARTED'};
const save=()=>writeFileSync(out+'/manifest.json',JSON.stringify(manifest,null,2)+'\n');
save();
function step(file,extra=[]){
 const r=spawnSync(process.execPath,[file,...extra],{cwd:root,stdio:'inherit'});
 manifest.steps.push({file,args:extra,status:r.status,signal:r.signal,error:r.error?.message});save();
 assert.equal(r.status,0,'Step failed: '+file);
}
try{
 writeFileSync(generated[0],execFileSync('git',['show',original+':'+source],{cwd:root,maxBuffer:16*1024*1024}),{flag:'wx'});
 step('test/benchmarks/oss-lab-006-strategy-prepare.mjs');
 manifest.sources=Object.fromEntries([source,...generated].map(p=>[p,hash(p)]));save();
 if(prepareOnly){manifest.status='PREPARED_ONLY';}
 else{
  const flags=['--hardware','--expect-vendor='+vendor];
  step('test/benchmarks/oss-lab-006-hybrid-readback-runner.mjs',flags);
  step('test/benchmarks/oss-lab-006-strategy-runner.mjs',flags);
  const a=JSON.parse(readFileSync(reports[1]+'/native.json','utf8')),b=JSON.parse(readFileSync(reports[0]+'/native.json','utf8'));
  assert.deepEqual(a.result.adapter,b.result.adapter,'Adapter identity changed between readback and timing');
  manifest.adapter=b.result.adapter;
  manifest.reports=Object.fromEntries(reports.map(p=>[p+'/native.json',hash(p+'/native.json')]));
  manifest.status='HARDWARE_CAMPAIGN_COMPLETE';
 }
 assert.equal(git('diff','--name-only'),'','Tracked files unexpectedly changed');
 console.log('OSS_LAB006_HARDWARE_'+manifest.status+' '+JSON.stringify(manifest));
}catch(e){manifest.status='FAILED';manifest.error=String(e.stack??e);throw e;}finally{manifest.ended=new Date().toISOString();save();}
