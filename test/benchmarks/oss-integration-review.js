import { Fn, uint, instancedArray, workgroupArray, instanceIndex, invocationLocalIndex } from 'three/tsl';
import { getSharedRenderer } from '../unit/src/nodes/tsl/gpu-test-utils.js';
import '../unit/src/nodes/tsl/TSLFnLayout.tests.js';
import '../unit/src/renderers/common/RenderList.tests.js';

const state=window.ossCombined={ready:false,error:null,tests:[],gpuErrors:[],lost:[],adapter:null};
let current;
QUnit.testStart(data=>{current={name:data.name,assertions:[]};});
QUnit.log(data=>current.assertions.push({result:data.result,message:data.message,actual:data.actual,expected:data.expected}));
QUnit.testDone(data=>state.tests.push({...current,total:data.total,failed:data.failed,passed:data.passed}));
QUnit.done(async data=>{state.stats=data;await new Promise(resolve=>setTimeout(resolve,100));state.ready=true;});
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
  QUnit.test('Combined void workgroup layout across shaders',async assert=>{
    const shared=workgroupArray('uint',8);
    const write=Fn(([slot,value])=>{shared.element(slot).assign(value);},'void').setLayout({name:'combinedWrite',type:'void',inputs:[{name:'slot',type:'uint'},{name:'value',type:'uint'}]});
    const read=Fn(([slot])=>shared.element(slot)).setLayout({name:'combinedRead',type:'uint',inputs:[{name:'slot',type:'uint'}]});
    for(const offset of [1,11]){
      const output=instancedArray(16,'uint'),canary=instancedArray(16,'uint');
      const kernel=Fn(()=>{
        write(invocationLocalIndex,instanceIndex.add(uint(offset)));
        output.element(instanceIndex).assign(read(invocationLocalIndex));
        canary.element(instanceIndex).assign(uint(91));
      })().compute(16,[8]);
      await renderer.computeAsync(kernel);
      const data=Array.from(new Uint32Array(await renderer.getArrayBufferAsync(output.value)));
      const witness=Array.from(new Uint32Array(await renderer.getArrayBufferAsync(canary.value)));
      assert.deepEqual(data,Array.from({length:16},(_,i)=>offset+i),'combined shader '+offset);
      assert.deepEqual(witness,Array(16).fill(91),'canary '+offset);
    }
  });
  QUnit.start();
}
init().catch(error=>{state.error=String(error);state.ready=true;});
