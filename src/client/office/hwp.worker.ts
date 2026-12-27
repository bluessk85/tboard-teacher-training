import init, { HwpDocument } from './vendor/rhwp/rhwp.js';
const wasmUrl = new URL('/office-assets/rhwp-wasm-v0144.bin', self.location.origin).href;
import { assertZipInflatesWithinLimits } from './vendor/zip-gate';
let doc: HwpDocument | undefined;
let ready: Promise<unknown> | undefined;
const host = self as unknown as { onmessage: ((e: MessageEvent)=>void) | null; postMessage: (value: unknown)=>void };
host.onmessage = async (e) => {
  try {
    if (e.data.kind==='open') {
      doc?.free(); doc=undefined;
      const bytes=new Uint8Array(e.data.bytes);
      if(bytes.byteLength > 25*1024*1024) throw Error('25MB 이하 파일만 지원합니다.');
      if(bytes[0]===0x50&&bytes[1]===0x4b) await assertZipInflatesWithinLimits(bytes,{maxParts:2500,maxPartBytes:24*1024*1024,maxTotalBytes:80*1024*1024},{allowHwpxBinDataTrailer:true});
      ready ??= (async()=>{const res=await fetch(wasmUrl);if(!res.ok||!res.body)throw Error('한글 엔진을 불러오지 못했습니다.');const raw=await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();return init({module_or_path:raw});})();
      await ready;
      doc=new HwpDocument(bytes);
      host.postMessage({count:doc.pageCount(), svg:doc.renderPageSvg(0),index:0});
    } else if(e.data.kind==='page'&&doc) {
      const i=e.data.index;
      if(!Number.isInteger(i)||i<0||i>=doc.pageCount())throw Error('페이지 범위를 확인하세요.');
      host.postMessage({count:doc.pageCount(),svg:doc.renderPageSvg(i),index:i});
    }
  } catch(err) { host.postMessage({error:err instanceof Error?err.message:String(err)}); }
};
