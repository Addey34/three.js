import {mkdir,writeFile} from 'node:fs/promises';
import {U} from './oss-lab-006-fixtures.js';
import {verify,compare} from './oss-lab-006-strategy.js';
globalThis.GPUBufferUsage=U;
const correctness=verify();if(correctness.length!==226)throw Error('missing fixture');
console.log('OSS_LAB006_STRATEGY_CORRECTNESS '+JSON.stringify({cases:correctness.length,examples:correctness.slice(0,26)}));
const report=await compare();
await mkdir('oss-lab006-strategy-results',{recursive:true});await writeFile('oss-lab006-strategy-results/recording.json',JSON.stringify({correctness,report},null,2));
console.log('OSS_LAB006_STRATEGY_CPU '+JSON.stringify(report.scenarios.map(({name,summary})=>({name,summary}))));
