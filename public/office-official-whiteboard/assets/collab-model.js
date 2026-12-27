// Conflict-safe three-way merge of native BoardDocument JSON. Whole objects are
// the minimum conflict unit; disjoint edits merge. No silent same-object overwrite.
(() => {
 const stable = x => x === undefined ? "undefined" : x === null || typeof x !== "object" ? JSON.stringify(x) :
   Array.isArray(x) ? "["+x.map(stable).join(",")+"]" : "{"+Object.keys(x).sort().map(k=>JSON.stringify(k)+":"+stable(x[k])).join(",")+"}";
 const same = (a,b)=>stable(a)===stable(b);
 const indexed = a => new Map(a.map(o=>[o.id,o]));
 function mergeValue(b,l,r,label){
   if(same(l,r))return l;
   if(same(l,b))return r;
   if(same(r,b))return l;
   throw new Error("동시에 수정된 항목: "+label);
 }
 function mergeList(b,l,r,label){
   const B=indexed(b),L=indexed(l),R=indexed(r),out=[];
   for(const id of new Set([...R.keys(),...L.keys(),...B.keys()])){
     const v=mergeValue(B.get(id),L.get(id),R.get(id),label+" "+id);
     if(v!==undefined)out.push(v);
   }
   return out.sort((a,b)=>(a.orderKey<b.orderKey?-1:a.orderKey>b.orderKey?1:0)||a.id.localeCompare(b.id));
 }
 function merge(base,local,remote){
   if(local.id!==base.id||remote.id!==base.id)throw new Error("다른 화이트보드 파일입니다.");
   const out={...remote};
   for(const key of new Set([...Object.keys(base),...Object.keys(local),...Object.keys(remote)])){
     if(["objects","pages","resources"].includes(key))continue;
     const val=mergeValue(base[key],local[key],remote[key],key);
     if(val===undefined)delete out[key];else out[key]=val;
   }
   out.pages=mergeList(base.pages,local.pages,remote.pages,"쪽");
   out.objects=mergeList(base.objects,local.objects,remote.objects,"객체");
   out.resources={};
   for(const k of new Set([...Object.keys(base.resources),...Object.keys(local.resources),...Object.keys(remote.resources)])){
     if(!/^res-[A-Za-z0-9_-]+$/.test(k))throw new Error("잘못된 리소스 ID");
     const v=mergeValue(base.resources[k],local.resources[k],remote.resources[k],"이미지 "+k);
     if(v!==undefined)Object.defineProperty(out.resources,k,{value:v,enumerable:true,writable:true,configurable:true});
   }
   if(out.pages.length===0||out.objects.some(o=>!out.pages.some(p=>p.id===o.pageId)))throw new Error("다른 사용자가 수정 중인 쪽을 삭제했습니다.");
   return out;
 }
 // Remote changes rebase native undo/redo snapshots. Remote operations are never
 // an undo step. Existing local strokes are not erased by undo from a peer.
 function history(snapshot,before,after){
   const out=structuredClone(snapshot);
   for(const key of ["pages","objects"]){
     const B=indexed(before[key]),A=indexed(after[key]),S=indexed(out[key]);
     for(const id of new Set([...A.keys(),...B.keys()]))if(!same(B.get(id),A.get(id))){
       const v=A.get(id); if(v===undefined)S.delete(id);else S.set(id,structuredClone(v));
     }
     out[key]=[...S.values()].sort((a,b)=>(a.orderKey<b.orderKey?-1:a.orderKey>b.orderKey?1:0)||a.id.localeCompare(b.id));
   }
   for(const k of new Set([...Object.keys(before.resources),...Object.keys(after.resources)]))if(!same(before.resources[k],after.resources[k])){
     if(after.resources[k]===undefined)delete out.resources[k];else out.resources[k]=structuredClone(after.resources[k]);
   }
   for(const k of new Set([...Object.keys(before),...Object.keys(after)]))if(!["pages","objects","resources"].includes(k)&&!same(before[k],after[k]))out[k]=structuredClone(after[k]);
   if(!out.pages.length||out.objects.some(o=>!out.pages.some(p=>p.id===o.pageId)))return null;
   return out;
 }
 window.tboardWhiteboardMerge={merge,history,same};
})();
