import { useEffect, useRef, useState } from 'react';
import { extractDocument, extension, type Section, readOfficeAttachment } from './preview';
import './office.css';
export function OfficePreview({name,bytes}:{name:string;bytes:Uint8Array}) {
  const [sections,setSections]=useState<Section[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  const [page,setPage]=useState({count:0,index:0,url:''});
  const worker=useRef<Worker|null>(null), timer=useRef<ReturnType<typeof setTimeout>|null>(null), object=useRef('');
  const hwp=['hwp','hwpx'].includes(extension(name));
  useEffect(()=>{
    let alive=true;setLoading(true);setError('');setSections([]);setPage({count:0,index:0,url:''});
    if(hwp){
      const w=new Worker(new URL('./hwp.worker.ts',import.meta.url),{type:'module'});worker.current=w;
      const stop=(message:string)=>{w.terminate();if(alive){setError(message);setLoading(false);}};
      w.onmessage=(e)=>{if(!alive)return;if(timer.current)clearTimeout(timer.current);setLoading(false);if(e.data.error){setError(e.data.error);return;}if(object.current)URL.revokeObjectURL(object.current);object.current=URL.createObjectURL(new Blob([e.data.svg],{type:'image/svg+xml'}));setPage({count:e.data.count,index:e.data.index,url:object.current});};
      w.onerror=()=>stop('한글 렌더링에 실패했습니다. 원본을 다운로드할 수 있습니다.');
      timer.current=setTimeout(()=>stop('한글 렌더링 시간이 초과되었습니다.'),40000);
      const copy=bytes.slice();w.postMessage({kind:'open',bytes:copy.buffer},[copy.buffer]);
    }else{extractDocument(name,bytes).then(s=>{if(alive){setSections(s);setLoading(false);}}).catch(e=>{if(alive){setError(String(e.message||e));setLoading(false);}});}
    return()=>{alive=false;worker.current?.terminate();worker.current=null;if(timer.current)clearTimeout(timer.current);if(object.current)URL.revokeObjectURL(object.current);object.current='';};
  },[name,bytes,hwp]);
  function go(index:number){if(!worker.current)return;setLoading(true);if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>{worker.current?.terminate();setLoading(false);setError('페이지 처리 시간이 초과되었습니다.');},15000);worker.current.postMessage({kind:'page',index});}
  return <div className="office-preview" aria-busy={loading}>
    {loading&&<p role="status">{hwp?'한글 페이지 불러오는 중… (첫 실행 시 엔진 다운로드)':'문서 내용 불러오는 중…'}</p>}
    {error&&<p role="alert" className="office-error">{error}</p>}
    {hwp&&page.url&&<><div className="office-pager"><button className="btn secondary" disabled={loading||page.index===0} onClick={()=>go(page.index-1)}>이전</button><span>{page.index+1} / {page.count}쪽</span><button className="btn secondary" disabled={loading||page.index+1>=page.count} onClick={()=>go(page.index+1)}>다음</button></div><img src={page.url} alt={`${page.index+1}쪽 미리보기`} /><small>브라우저 한글 렌더링입니다. 실제 한컴 출력과 다를 수 있습니다.</small></>}
    {!hwp&&!loading&&!error&&<><small>문서의 내용 미리보기입니다. 원본 서식·차트·이미지는 다운로드하여 확인하세요.</small>{sections.length===0?<p>표시할 본문이 없습니다.</p>:sections.map((s,i)=><section key={i}><h3>{s.title}</h3><pre>{s.text||'텍스트 없음'}</pre></section>)}</>}
  </div>;
}
export function AttachmentOfficePreview({name,src}:{name:string;src:string}){
  const [bytes,setBytes]=useState<Uint8Array|null>(null),[error,setError]=useState('');
  useEffect(()=>{const ctrl=new AbortController();setBytes(null);setError('');void(async()=>{try{const buf=await readOfficeAttachment(src,ctrl.signal);if(!ctrl.signal.aborted)setBytes(buf);}catch(e){if(!ctrl.signal.aborted)setError(e instanceof Error?e.message:String(e));}})();return()=>ctrl.abort();},[name,src]);
  return error?<p role="alert" className="office-error">{error}</p>:bytes?<OfficePreview name={name} bytes={bytes}/>:<p role="status">파일 불러오는 중…</p>;
}
