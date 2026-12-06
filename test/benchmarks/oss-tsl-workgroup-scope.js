import { WebGPURenderer } from 'three/webgpu';
import { Fn, uint, instancedArray, workgroupArray, workgroupBarrier, atomicAdd, atomicLoad, instanceIndex, invocationLocalIndex } from 'three/tsl';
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
  const unnamed=workgroupArray('uint',width);
  const nestedInner=makeLayout('ossInner',unnamed);
  const nestedOuter=Fn(([slot,value])=>nestedInner(slot,value)).setLayout({name:'ossOuter',type:'uint',inputs:[{name:'slot',type:'uint'},{name:'value',type:'uint'}]});
  const counter=workgroupArray('uint',1).toAtomic().setName('ossAtomic');
  const increment=Fn(([value])=>atomicAdd(counter.element(uint(0)),value)).setLayout({name:'ossIncrement',type:'uint',inputs:[{name:'value',type:'uint'}]});
  let pureBuilds=0,dependentBuilds=0;
  const pure=Fn(([value])=>{pureBuilds++;return value.add(uint(2));}).setLayout({name:'ossPure',type:'uint',inputs:[{name:'value',type:'uint'}]});
  const countedArray=workgroupArray('uint',width).setName('ossCounted');
  const counted=Fn(([slot,value])=>{dependentBuilds++;countedArray.element(slot).assign(value);return countedArray.element(slot);}).setLayout({name:'ossCountedFn',type:'uint',inputs:[{name:'slot',type:'uint'},{name:'value',type:'uint'}]});
  for(const mode of ['inline','freshLayout','reusedLayout','neighborLayout','nestedLayout','atomicLayout','pureCache','dependentCache']){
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
        }else if(mode==='nestedLayout'){
          output.element(instanceIndex).assign(nestedOuter(slot,value));
        }else if(mode==='atomicLayout'){
          // Return old atomic value to an independent buffer: the call cannot be discarded.
          const previous=increment(uint(offset));
          output.element(instanceIndex).assign(previous);
          workgroupBarrier();
          canary.element(instanceIndex).assign(atomicLoad(counter.element(uint(0))));
        }else if(mode==='pureCache'){
          output.element(instanceIndex).assign(pure(value));
        }else if(mode==='dependentCache'){
          output.element(instanceIndex).assign(counted(slot,value));
        }else{
          output.element(instanceIndex).assign((mode==='freshLayout'?fresh:reused)(slot,value));
        }
        if(mode!=='atomicLayout')canary.element(instanceIndex).assign(uint(91));
      })().compute(count,[width]);
      const start=shaders.length,errors=state.gpuErrors.length;
      await renderer.computeAsync(kernel);
      await device.queue.onSubmittedWorkDone();
      const actual=Array.from(new Uint32Array(await renderer.getArrayBufferAsync(output.value)));
      const sentinel=Array.from(new Uint32Array(await renderer.getArrayBufferAsync(canary.value)));
      await device.queue.onSubmittedWorkDone();
      await new Promise(resolve=>setTimeout(resolve,50));
      const expected=Array.from({length:count},(_,i)=>mode==='atomicLayout'?(i%width)*offset:offset+(mode==='neighborLayout'?Math.floor(i/width)*width+(i+1)%width:i)+(mode==='pureCache'?2:0));
      // Atomic ordering is intentionally unspecified. Compare a permutation per workgroup.
      const normalized=mode==='atomicLayout'?Array.from({length:count/width},(_,g)=>actual.slice(g*width,(g+1)*width).sort((a,b)=>a-b)).flat():actual;
      const expectedSentinel=mode==='atomicLayout'?width*offset:91;
      const caseErrors=state.gpuErrors.slice(errors);
      const outcome=caseErrors.length?'GPU_ERROR':sentinel.some(x=>x!==expectedSentinel)?'INVALID_DISPATCH':JSON.stringify(normalized)===JSON.stringify(expected)?'MATCH':'WRONG_VALUE';
      state.results.push({mode,offset,actual,normalized,expected,sentinel,expectedSentinel,outcome,gpuErrors:caseErrors,shaders:shaders.slice(start),pureBuilds,dependentBuilds});
    }
  }
  state.cacheCounts={pureBuilds,dependentBuilds};
  device.createShaderModule=create;
  state.ready=true;
}
run().catch(error=>{state.error=String(error);state.ready=true;});
