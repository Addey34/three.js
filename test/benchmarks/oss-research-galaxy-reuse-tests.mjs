import assert from 'node:assert/strict';
import {readFile,writeFile,copyFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const galaxy=resolve(process.argv[2]??'galaxy'),core=resolve(galaxy,'src/core');
await copyFile(new URL('./oss-research-galaxy-tile-heap.mjs',import.meta.url),resolve(core,'tileHeapR07Candidate.mjs'));
await writeFile(resolve(core,'tileHeapR07Adapter.ts'),`// Temporary CI fixture, never committed to Galaxy.
import assert from 'node:assert/strict';
import {selectTiles as baseline, type TileView, type TileSelectionOptions} from './tileSelection';
import {tileMatrix} from './tilePyramid';
// @ts-expect-error experimental JavaScript module
import {selectTilesHeap} from './tileHeapR07Candidate.mjs';
export {tileBudgetForSize} from './tileSelection';
export type {TileView,TileSelectionOptions} from './tileSelection';
export function selectTiles(view: TileView, options: TileSelectionOptions) {
 const result=selectTilesHeap(view,options,tileMatrix);
 assert.deepEqual(result,baseline(view,options));
 return result;
}
`);
for(const name of ['tileSelection.test.ts','tileSelection.equivalence.test.ts']){
 const source=await readFile(resolve(core,name),'utf8');
 const changed=source.replace(/from '\.\/tileSelection';/g,"from './tileHeapR07Adapter';");
 assert.notEqual(changed,source,'test must be wired to candidate');
 await writeFile(resolve(core,name.replace('.test.ts','.r07.test.ts')),changed);
}
