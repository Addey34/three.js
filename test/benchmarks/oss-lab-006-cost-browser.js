import {measure} from './oss-lab-006-cost.js';
const state=window.ossLab006Cost={ready:false,error:null,errors:[],adapter:null,report:null};
async function run(){
 const adapter=await navigator.gpu?.requestAdapter();if(!adapter)throw Error('Native WebGPU required');
 state.adapter=Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,adapter.info?.[k]??null]));
 const device=await adapter.requestDevice();device.addEventListener('uncapturederror',e=>state.errors.push(e.error.message));device.pushErrorScope('validation');
 try{state.report=await measure(device);const e=await device.popErrorScope();if(e)throw Error(e.message);}finally{device.destroy();}
}
run().catch(e=>{state.error=String(e.stack||e);}).finally(()=>{state.ready=true;});
