import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { createEditor, type RhwpEditor } from '@rhwp/editor';
import { assertZipInflatesWithinLimits } from './vendor/zip-gate';
import { readOfficeAttachment } from './preview';
import { OfficeMcpPanel } from './OfficeMcpPanel';
import { officeBoardQuery } from './officeNavigation';
import { OfficeEditorToolbar } from './OfficeEditorToolbar';
export function HwpEditorPage(){
 const host=useRef<HTMLDivElement>(null),editor=useRef<RhwpEditor|null>(null),input=useRef<HTMLInputElement>(null);const navigate=useNavigate();const routeLocation=useLocation();const initial=useRef(routeLocation.state as {name?:string;src?:string}|null);
 const [busy,setBusy]=useState(true),[ready,setReady]=useState(false),[name,setName]=useState('새 문서.hwp'),[status,setStatus]=useState('한글 편집기를 준비하고 있습니다…');
 const dirty=useRef(false);const [docVersion,setDocVersion]=useState(0);
 useEffect(()=>{let stopped=false;let e:RhwpEditor|undefined;void(async()=>{try{e=await createEditor(host.current!,{studioUrl:new URL('/office-studio/index.html',location.origin).href,width:'100%',height:'100%',requestTimeoutMs:60000});if(stopped){e.destroy();return;}editor.current=e;const attachment=initial.current;let bytes:Uint8Array;let initialName='새 문서.hwp';if(attachment?.src&&attachment.name&&/\.(hwp|hwpx)$/i.test(attachment.name)){bytes=await readOfficeAttachment(attachment.src);initialName=attachment.name;if(bytes[0]===0x50&&bytes[1]===0x4b)await assertZipInflatesWithinLimits(bytes,{maxParts:2500,maxPartBytes:24*1024*1024,maxTotalBytes:80*1024*1024},{allowHwpxBinDataTrailer:true});}else{const r=await fetch('/office-studio/blank.hwp');if(!r.ok)throw Error('새 문서 양식을 읽을 수 없습니다.');bytes=new Uint8Array(await r.arrayBuffer());}if(stopped)return;await e.loadFile(bytes,initialName,{skipUnsavedGuard:true});if(stopped)return;setName(initialName);const mark=()=>{dirty.current=true;};e.element.contentDocument?.addEventListener('keydown',mark,true);e.element.contentDocument?.addEventListener('pointerdown',mark,true);setReady(true);setStatus('편집 준비 완료 · 파일은 브라우저에서 처리됩니다.');}catch(err){if(!stopped)setStatus(`편집기 실행 실패: ${err instanceof Error?err.message:String(err)}`);}finally{if(!stopped)setBusy(false);}})();return()=>{stopped=true;e?.destroy();editor.current=null;};},[]);
 useEffect(()=>{const guard=(event:BeforeUnloadEvent)=>{if(ready&&dirty.current){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',guard);return()=>window.removeEventListener('beforeunload',guard);},[ready]);
 async function allow(){if(!editor.current)return true;try{const state=await editor.current.getDocumentState();return !state.dirty||window.confirm('저장하지 않은 수정 사항이 있습니다. 현재 문서를 닫을까요?');}catch{return !dirty.current||window.confirm('수정 사항을 내보내지 않고 닫을까요?');}}
 async function open(f:File|undefined){if(!f||!editor.current)return;if(!/\.(hwp|hwpx)$/i.test(f.name)||f.size>25*1024*1024){setStatus('HWP/HWPX 25MB 이하 파일을 선택해 주세요.');return;}if(!(await allow()))return;setDocVersion(v=>v+1);setBusy(true);try{const bytes=new Uint8Array(await f.arrayBuffer());if(bytes[0]===0x50&&bytes[1]===0x4b)await assertZipInflatesWithinLimits(bytes,{maxParts:2500,maxPartBytes:24*1024*1024,maxTotalBytes:80*1024*1024},{allowHwpxBinDataTrailer:true});await editor.current.loadFile(bytes,f.name,{skipUnsavedGuard:true});dirty.current=true;setName(f.name);setStatus('문서를 열었습니다. 편집 후 사본으로 내려받으세요.');}catch(e){setStatus(`파일 열기 실패: ${(e as Error).message||e}`);}finally{setBusy(false);}}
 async function blank(){if(!editor.current||!(await allow()))return;setDocVersion(v=>v+1);setBusy(true);try{const r=await fetch('/office-studio/blank.hwp');await editor.current.loadFile(await r.arrayBuffer(),'새 문서.hwp',{skipUnsavedGuard:true});setName('새 문서.hwp');dirty.current=true;setStatus('새 문서가 열렸습니다.');}catch(e){setStatus(String(e));}finally{setBusy(false);}}
 async function save(format:'hwp'|'hwpx'){if(!editor.current)return;setBusy(true);try{const data=format==='hwp'?await editor.current.exportHwp():await editor.current.exportHwpx();const out=name.replace(/\.(hwp|hwpx)$/i,'')+'_편집본.'+format;const url=URL.createObjectURL(new Blob([data.slice().buffer],{type:'application/octet-stream'}));const a=document.createElement('a');a.href=url;a.download=out;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);setStatus(`${out} 다운로드 요청 완료. 원본은 변경하지 않았습니다.`);dirty.current=false;/* do not clear studio recovery: browser cannot guarantee the save succeeded */}catch(e){setStatus(`내보내기 실패: ${(e as Error).message||e}`);}finally{setBusy(false);}}
 return <main className="office-editor-shell">
  <OfficeEditorToolbar kind="한글" name={name} ready={ready} status={status}
   back={<button type="button" className="office-back" aria-label="오피스로 돌아가기" title="오피스로 돌아가기" onClick={()=>void allow().then(ok=>ok&&navigate('/office'+officeBoardQuery(routeLocation.search)))}><span aria-hidden="true">←</span></button>}
   actions={<>
    <button className="office-action" disabled={!ready||busy} onClick={()=>void blank()}>새 문서</button>
    <button className="office-action" disabled={!ready||busy} onClick={()=>input.current?.click()}>파일 열기</button>
    <input ref={input} type="file" accept=".hwp,.hwpx" hidden onChange={e=>{void open(e.target.files?.[0]);e.target.value='';}}/>
    <button className="office-action" disabled={!ready||busy} onClick={()=>void save('hwp')}>HWP 저장</button>
    <button className="office-action primary" disabled={!ready||busy} onClick={()=>void save('hwpx')}>HWPX 저장</button>
   </>}
   connection={<OfficeMcpPanel key={docVersion} editor={editor.current} disabled={!ready||busy}/>}
  />
  <div className="office-editor-workspace"><div className="office-editor-status" role="status" data-alert={String(!ready||/실패|오류|이하 파일/.test(status)||status.includes('다운로드 요청 완료'))}>{status}</div>
   <div className="office-editor-host" ref={host} onPointerDown={()=>{dirty.current=true;}} aria-label="한글 문서 편집 영역"/>
  </div>
 </main>;
}
