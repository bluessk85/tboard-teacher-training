import{j as w,g as p,b as d,P as f,c as P,e as B,h as I}from"./index-jw3Mu_81.js";async function C(t){let n;try{n=await w.load(t,{ignoreEncryption:!0,updateMetadata:!1,throwOnInvalidObject:!1})}catch{return null}const e=n.context,{Root:r,Encrypt:i,Info:c,ID:u}=e.trailerInfo;if(!(r instanceof p)||i!==void 0&&!(i instanceof p)||n.isEncrypted&&M(n))return null;const a=e.lookup(r);if(!(a instanceof d))return null;const h=a.get(f.of("Pages"));if(!(h instanceof p))return null;const g=[],j=new Set([h.toString()]),k=o=>{const m=e.lookup(o);if(!(m instanceof d))return;const s=m.lookup(f.of("Kids"));if(s instanceof P)for(let x=0;x<s.size();x++){const l=s.get(x);!(l instanceof p)||j.has(l.toString())||(j.add(l.toString()),e.lookup(l)instanceof d?k(l):g.push({ref:l,parent:o,mediaBox:O(n,s)}))}};if(k(h),g.length===0)return null;const D=z(t);if(D===null)return null;const b=[`
`];let S=t.length+1;const y=[];for(const o of g){const m=o.mediaBox?`/MediaBox${o.mediaBox}`:"",s=`${o.ref.objectNumber} ${o.ref.generationNumber} obj
<</Type/Page/Parent ${o.parent.toString()}/Resources<<>>${m}>>
endobj
`;y.push(`${o.ref.objectNumber} 1
${A(S)} ${String(o.ref.generationNumber).padStart(5,"0")} n\r
`),b.push(s),S+=s.length}const F=`<</Size ${Math.max(e.largestObjectNumber,...g.map(o=>o.ref.objectNumber))+1}/Prev ${D}/Root ${r.toString()}`+(i?`/Encrypt ${i.toString()}`:"")+(c instanceof p?`/Info ${c.toString()}`:"")+(u instanceof P?`/ID${u.toString()}`:"")+">>";b.push(`xref
0 1
0000000000 65535 f\r
${y.join("")}trailer
${F}
startxref
${S}
%%EOF
`);const N=v(b.join("")),$=new Uint8Array(t.length+N.length);return $.set(t),$.set(N,t.length),{bytes:$,blankPages:g.length}}function M(t){return t.context.enumerateIndirectObjects().some(([,n])=>n instanceof B&&n.dict.get(f.of("Type"))===f.of("ObjStm"))}function O(t,n){for(let e=0;e<n.size();e++){let r=t.context.lookup(n.get(e));for(let i=0;r instanceof d&&i<32;i++){const c=r.lookup(f.of("MediaBox"));if(c instanceof P&&c.size()===4){const u=c.asArray().map(a=>t.context.lookup(a));if(u.every(a=>a instanceof I))return`[${u.map(a=>a.asNumber()).join(" ")}]`}r=r.lookup(f.of("Parent"))}}return null}function z(t){const r=[...String.fromCharCode(...t.subarray(Math.max(0,t.length-2048))).matchAll(/startxref\s+(\d+)/g)].at(-1);return r?Number(r[1]):null}const A=t=>String(t).padStart(10,"0");function v(t){const n=new Uint8Array(t.length);for(let e=0;e<t.length;e++)n[e]=t.charCodeAt(e)&255;return n}export{C as patchMissingPageKids};
