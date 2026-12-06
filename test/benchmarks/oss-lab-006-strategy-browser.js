import {compare} from './oss-lab-006-strategy.js';
const s=window.ossLab006Strategy={ready:false,error:null,errors:[],adapter:null,report:null};
async function run(){
 const adapter=await navigator.gpu?.requestAdapter();if(!adapter)throw Error('WebGPU required');
 const device=await adapter.requestDevice();s.adapter={vendor:adapter.info?.vendor,architecture:adapter.info?.architecture,isFallbackAdapter:adapter.info?.isFallbackAdapter};
 device.addEventListener('uncapturederror',e=>s.errors.push(e.error.message));device.pushErrorScope('validation');
 try{s.report=await compare(device);const e=await device.popErrorScope();if(e)throw Error(e.message);}finally{device.destroy();}
}
run().catch(e=>{s.error=String(e.stack||e);}).finally(()=>{s.ready=true;});
