import { getSharedRenderer } from '../unit/src/nodes/tsl/gpu-test-utils.js';
import '../unit/src/nodes/tsl/TSLFnLayout.tests.js';
const state=window.ossPermanent={ready:false,error:null,tests:[],gpuErrors:[],lost:[],adapter:null};
let current;
QUnit.testStart(data=>{current={name:data.name,assertions:[]};});
QUnit.log(data=>current.assertions.push({result:data.result,message:data.message,actual:data.actual,expected:data.expected}));
QUnit.testDone(data=>state.tests.push({...current,total:data.total,failed:data.failed,passed:data.passed}));
QUnit.done(async data=>{
  state.stats=data;
  await new Promise(resolve=>setTimeout(resolve,100));
  state.ready=true;
});
async function init(){
  const renderer=await getSharedRenderer('webgpu');
  if(!renderer?.backend.isWebGPUBackend)throw Error('WebGPU required');
  const device=renderer.backend.device;
  state.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,device.adapterInfo?.[k]??null]));
  if(!state.adapter.vendor&&!state.adapter.architecture)throw Error('Missing adapter identity');
  device.addEventListener('uncapturederror',e=>state.gpuErrors.push(String(e.error.message)));
  device.lost.then(info=>state.lost.push(info.reason));
  const gl=await getSharedRenderer('webgl');
  if(!gl?.backend.isWebGLBackend)throw Error('WebGL required for existing layout tests');
  QUnit.start();
}
init().catch(error=>{state.error=String(error);state.ready=true;});
