// Hardware gate shared by the readback and timing pages.
export function describeAdapter(adapter) {
 const info=adapter.info;
 return Object.fromEntries(['vendor','architecture','device','description','isFallbackAdapter'].map(k=>[k,info?.[k]??null]));
}
export function requireHardware(adapter) {
 const info=describeAdapter(adapter),params=new URLSearchParams(location.search);
 if(params.get('hardware')==='1'){
  const vendor=params.get('vendor');
  if(info.isFallbackAdapter!==false||!info.vendor||!info.architecture||/swiftshader|llvmpipe|software|warp|basic render/i.test(JSON.stringify(info)))throw Error('Physical WebGPU adapter not established: '+JSON.stringify(info));
  if(vendor&&!info.vendor.toLowerCase().includes(vendor.toLowerCase()))throw Error('Unexpected WebGPU adapter vendor: '+JSON.stringify(info));
 }
 return info;
}
