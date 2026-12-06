import { WebGPURenderer } from 'three/webgpu';
import { Fn, uint, instancedArray, workgroupArray, workgroupBarrier, instanceIndex, invocationLocalIndex } from 'three/tsl';
const state=window.ossScope={ready:false,error:null,adapter:null,results:[],gpuErrors:[],lost:[]};
async function run(){
  const renderer=new WebGPURenderer();
  await renderer.init();
  if(!renderer.backend.isWebGPUBackend)throw Error('WebGPU required');
  const device=renderer.backend.device;
  state.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,device.adapterInfo?.[k]??null]));
  if(!state.adapter.vendor&&!state.adapter.architecture)throw Error('Missing adapter identity');
  device.addEventListener('uncapturederror',e=>state.gpuErrors.push(String(e.error.message)));
  device.lost.then(info=>state.lost.push(info.reason));
  const shaders=[];
  const create=device.createShaderModule.bind(device);
  device.createShaderModule=descriptor=>{shaders.push(descriptor.code);return create(descriptor);};
  const width=8,count=16;
  const makeLayout=(name,shared)=>Fn(([slot,value])=>{
    shared.element(slot).assign(value);
    return shared.element(slot);
  }).setLayout({name,type:'uint',inputs:[{name:'slot',type:'uint'},{name:'value',type:'uint'}]});
  const shared=workgroupArray('uint',width).setName('ossShared');
  const reused=makeLayout('ossLayout',shared);
  const external=workgroupArray('uint',width).setName('ossExternal');
  const readNeighbor=Fn(([slot])=>external.element(slot)).setLayout({name:'ossReadNeighbor',type:'uint',inputs:[{name:'slot',type:'uint'}]});
  for(const mode of ['inline','freshLayout','reusedLayout','neighborLayout']){
    for(const offset of [1,11]){
      const output=instancedArray(count,'uint'),canary=instancedArray(count,'uint');
      const local=workgroupArray('uint',width);
      const fresh=makeLayout('ossFresh',local);
      const kernel=Fn(()=>{
        const value=instanceIndex.add(uint(offset));
        const slot=invocationLocalIndex;
        if(mode==='inline'){
          local.element(slot).assign(value);
          output.element(instanceIndex).assign(local.element(slot));
        }else if(mode==='neighborLayout'){
          external.element(slot).assign(value);
          workgroupBarrier();
          output.element(instanceIndex).assign(readNeighbor(slot.add(uint(1)).mod(uint(width))));
        }else{
          output.element(instanceIndex).assign((mode==='freshLayout'?fresh:reused)(slot,value));
        }
        canary.element(instanceIndex).assign(uint(91));
      })().compute(count,[width]);
      const start=shaders.length,errors=state.gpuErrors.length;
      await renderer.computeAsync(kernel);
      await device.queue.onSubmittedWorkDone();
      const actual=Array.from(new Uint32Array(await renderer.getArrayBufferAsync(output.value)));
      const sentinel=Array.from(new Uint32Array(await renderer.getArrayBufferAsync(canary.value)));
      await device.queue.onSubmittedWorkDone();
      await new Promise(resolve=>setTimeout(resolve,50));
      const expected=Array.from({length:count},(_,i)=>offset+(mode==='neighborLayout'?Math.floor(i/width)*width+(i+1)%width:i));
      const caseErrors=state.gpuErrors.slice(errors);
      const outcome=caseErrors.length?'GPU_ERROR':sentinel.some(x=>x!==91)?'INVALID_DISPATCH':JSON.stringify(actual)===JSON.stringify(expected)?'MATCH':'WRONG_VALUE';
      state.results.push({mode,offset,actual,expected,sentinel,outcome,gpuErrors:caseErrors,shaders:shaders.slice(start)});
    }
  }
  device.createShaderModule=create;
  state.ready=true;
}
run().catch(error=>{state.error=String(error);state.ready=true;});
