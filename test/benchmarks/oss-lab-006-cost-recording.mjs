import {mkdir,writeFile} from 'node:fs/promises';
import {U} from './oss-lab-006-fixtures.js';
import {measure} from './oss-lab-006-cost.js';
globalThis.GPUBufferUsage=U;
const report=await measure();
await mkdir('oss-lab006-cost-results',{recursive:true});
await writeFile('oss-lab006-cost-results/recording-cost.json',JSON.stringify(report,null,2));
console.log('OSS_LAB006_COST_RECORDING '+JSON.stringify(report.scenarios.map(({name,expected,summary})=>({name,expected,summary}))));
