import { WebGPURenderer } from 'three/webgpu';
import { Fn, If, uint, instancedArray, workgroupArray, workgroupBarrier, instanceIndex, invocationLocalIndex, wgsl, wgslFn } from 'three/tsl';
import Node from '../../src/nodes/core/Node.js';

// Test-only declaration node. No exported TSL API or initialization policy.
class ScopedScalar extends Node {
  constructor(scope){super('uint');this.scope=scope;this.name='ossScalar_'+this.id;}
  isCacheable(){return false;}
  generate(builder){
    if(builder.shaderStage!=='compute')throw Error('Prototype is compute-only');
    return builder.getScopedArray(this.name,this.scope,'uint',null,false);
  }
}

const state=window.ossPrivate={ready:false,error:null,adapter:null,results:[],gpuErrors:[],lost:[]};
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
  const setterLayout={name:'ossSet',type:'uint',inputs:[{name:'value',type:'uint'}]};
  const getterLayout={name:'ossGet',type:'uint',inputs:[]};

  // Native module-scope private state is the reference behavior.
  const nativeDeclaration=wgsl('var<private> ossNative : u32;');
  const nativeSet=wgslFn('fn ossNativeSet(value: u32) -> u32 { let previous = ossNative; ossNative = value; return previous; }',[nativeDeclaration]);
  const nativeGet=wgslFn('fn ossNativeGet() -> u32 { return ossNative; }',[nativeDeclaration]);
  const pure=Fn(([value])=>value).setLayout({name:'ossPure',type:'uint',inputs:[{name:'value',type:'uint'}]});

  for(const mode of ['nativePrivate','parameterReturn','privateArrayCaller','privateArrayLayouts','scalarPrivate','scalarWorkgroup']){
    // Unsupported Private scope is a diagnostic only, never a public API recommendation.
    const array=workgroupArray('uint',1).setScope('Private').setName('ossPrivateArray');
    const scalar=mode==='scalarPrivate'||mode==='scalarWorkgroup';
    const shared=scalar?new ScopedScalar(mode==='scalarPrivate'?'private':'workgroup'):array.element(uint(0));
    const setValue=Fn(([value])=>{
      const previous=shared.toVar();
      shared.assign(value);
      return previous;
    }).setLayout(setterLayout);
    const getValue=Fn(()=>shared).setLayout(getterLayout);

    for(const offset of [1,11]){
      const output=instancedArray(count,'uint'),prior=instancedArray(count,'uint'),canary=instancedArray(count,'uint');
      const kernel=Fn(()=>{
        const value=instanceIndex.add(uint(offset));
        if(mode==='nativePrivate'){
          prior.element(instanceIndex).assign(nativeSet(value));
          output.element(instanceIndex).assign(nativeGet());
        }else if(mode==='parameterReturn'){
          prior.element(instanceIndex).assign(uint(0));
          output.element(instanceIndex).assign(pure(value));
        }else if(mode==='scalarWorkgroup'){
          // One writer per group, all invocations read after the barrier.
          If(invocationLocalIndex.equal(uint(0)),()=>{
            prior.element(instanceIndex).assign(setValue(value));
          });
          workgroupBarrier();
          output.element(instanceIndex).assign(getValue());
        }else{
          prior.element(instanceIndex).assign(setValue(value));
          output.element(instanceIndex).assign(mode==='privateArrayLayouts'||mode==='scalarPrivate'?getValue():shared);
        }
        canary.element(instanceIndex).assign(uint(91));
      })().compute(count,[width]);
      const start=shaders.length,errors=state.gpuErrors.length;
      await renderer.computeAsync(kernel);
      await device.queue.onSubmittedWorkDone();
      const actual=Array.from(new Uint32Array(await renderer.getArrayBufferAsync(output.value)));
      const previous=Array.from(new Uint32Array(await renderer.getArrayBufferAsync(prior.value)));
      const sentinel=Array.from(new Uint32Array(await renderer.getArrayBufferAsync(canary.value)));
      await device.queue.onSubmittedWorkDone();
      await new Promise(resolve=>setTimeout(resolve,75));
      const expected=Array.from({length:count},(_,i)=>offset+(mode==='scalarWorkgroup'?Math.floor(i/width)*width:i));
      const caseErrors=state.gpuErrors.slice(errors);
      const outcome=caseErrors.length?'GPU_ERROR':sentinel.some(v=>v!==91)?'INVALID_DISPATCH':JSON.stringify(actual)===JSON.stringify(expected)&&previous.every(v=>v===0)?'MATCH':'WRONG_VALUE';
      state.results.push({mode,offset,actual,expected,previous,sentinel,outcome,gpuErrors:caseErrors,shaders:shaders.slice(start)});
    }
  }
  device.createShaderModule=create;
  state.ready=true;
}
run().catch(error=>{state.error=String(error);state.ready=true;});
