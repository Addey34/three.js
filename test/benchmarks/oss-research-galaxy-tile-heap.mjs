// Experimental only. Finite or infinite non-NaN pixelsPerTexel; pure view callbacks.
export function selectTilesHeap(view,options,tileMatrix,stats={comparisons:0}){
 const {shape,maxLevel,firstDrawableLevel,maxTiles}=options;
 if(maxTiles<=0||firstDrawableLevel>maxLevel)return [];
 const root=tileMatrix(shape.referenceLevel??0,shape),limit=options.maxLevelAt??(()=>maxLevel);
 const leaves=new Map(),heap=[];
 const drawable=n=>n.index.level>=firstDrawableLevel;
 const ahead=(a,b)=>{stats.comparisons++;return a.p>b.p||(a.p===b.p&&a.path<b.path);};
 function push(n){let i=heap.length;heap.push(n);while(i>0){const p=(i-1)>>1;if(!ahead(n,heap[p]))break;heap[i]=heap[p];i=p;}heap[i]=n;}
 function pop(){const top=heap[0],last=heap.pop();if(heap.length){let i=0;while(i*2+1<heap.length){let j=i*2+1;if(j+1<heap.length&&ahead(heap[j+1],heap[j]))j++;if(!ahead(heap[j],last))break;heap[i]=heap[j];i=j;}heap[i]=last;}return top;}
 function visit(index,path){if(!view.visible(index))return null;const p=view.pixelsPerTexel(index);if(Number.isNaN(p))throw Error('NaN not in experimental domain');const n={index,p,path};return !drawable(n)&&p<=1?null:n;}
 function add(n){leaves.set(n.path,n);if(n.index.level<limit(n.index)&&(!drawable(n)||n.p>1))push(n);}
 let painted=0;
 for(let row=0;row<root.rows;row++)for(let column=0;column<root.columns;column++){const n=visit({level:root.level,row,column},String(row*root.columns+column).padStart(12,'0'));if(n){add(n);painted+=Number(drawable(n));}}
 while(heap.length){
   const parent=pop(),children=[];
   for(let dr=0;dr<2;dr++)for(let dc=0;dc<2;dc++){const n=visit({level:parent.index.level+1,row:parent.index.row*2+dr,column:parent.index.column*2+dc},parent.path+String(dr*2+dc));if(n)children.push(n);}
   const next=painted-Number(drawable(parent))+children.filter(drawable).length;
   // Preserve the actual baseline's stop-on-first-over-budget behavior.
   if(next>maxTiles)break;
   leaves.delete(parent.path);for(const n of children)add(n);painted=next;
 }
 return [...leaves.values()].filter(drawable).sort((a,b)=>b.index.level-a.index.level||b.p-a.p||(a.path<b.path?-1:a.path>b.path?1:0)).map(n=>n.index);
}
