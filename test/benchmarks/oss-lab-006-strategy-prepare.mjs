import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
const root='src/renderers/webgpu/utils/';
const input=await readFile(root+'WebGPUAttributeUtils.js','utf8');
const start=input.indexOf('function coalesceUpdateRanges('),end=input.indexOf('\n/**',start);
assert(start>=0&&end>start);
const replacement="function coalesceUpdateRanges( ranges, length ) {\n\n\tlet merged = null;\n\tlet first = 0;\n\tlet start, end;\n\n\tfor ( let i = 0; i < ranges.length; i ++ ) {\n\n\t\tconst range = ranges[ i ];\n\n\t\tif ( range === null || range === undefined ) return ranges;\n\n\t\tconst s = range.start;\n\t\tconst count = range.count;\n\n\t\tif ( ! Number.isSafeInteger( s ) || ! Number.isSafeInteger( count ) || s < 0 || count <= 0 || s > length - count ) return ranges;\n\n\t\tconst e = s + count;\n\n\t\tif ( i === 0 ) {\n\n\t\t\tstart = s;\n\t\t\tend = e;\n\n\t\t} else if ( s <= end && e >= start ) {\n\n\t\t\tif ( merged === null ) merged = ranges.slice( 0, first );\n\n\t\t\tstart = Math.min( start, s );\n\t\t\tend = Math.max( end, e );\n\n\t\t} else {\n\n\t\t\tif ( merged !== null ) merged.push( { start, count: end - start } );\n\n\t\t\tfirst = i;\n\t\t\tstart = s;\n\t\t\tend = e;\n\n\t\t}\n\n\t}\n\n\tif ( merged === null ) return ranges;\n\n\tmerged.push( { start, count: end - start } );\n\n\treturn merged;\n\n}\n";
await writeFile(root+'WebGPUAttributeUtils.lab006-v3.js',input.slice(0,start)+replacement+input.slice(end),{flag:'wx'});
