import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import JSZip from "jszip";
import { encodeBoardSlug } from "@shared/utils";
import { isWhiteboardArchiveShape, WHITEBOARD_MAX_BYTES, WHITEBOARD_MIME } from "@shared/whiteboardArchive";
import "./nativeBoardWhiteboard.css";
import { StructuredMcpPanel } from "../office/editors/StructuredMcpPanel";
import type { StructuredPreparation } from "../office/editors/structuredEditing";
import { NativeWhiteboardCollab } from "../lib/nativeWhiteboardCollab";

type Initial = { ok: true; kind: "new" } | { ok: true; kind: "whiteboard"; filePath: string; bytes: Uint8Array };
type Action = { id: string; mode: "shared" | "copy" | "ai-copy" };
type PendingReq={ resolve:(v:unknown)=>void; reject:()=>void; timer:ReturnType<typeof setTimeout> };
type WbState={wbReady:boolean;wbRevision:number};
type McpMode="none"|"read"|"local";
type WbModel={docVersion:number;mode:McpMode};
export default function NativeBoardWhiteboard({ slug, title, canWrite, isOwner=false, onClose, onShare }: { slug: string; title: string; canWrite: boolean; isOwner?:boolean; onClose: () => void; onShare?: () => void }) {
  const apiPath = `/api/boards/${encodeBoardSlug(slug)}/whiteboard`;
  const frame = useRef<HTMLIFrameElement>(null);
  const port = useRef<MessagePort | null>(null);
  const active = useRef<Action | null>(null);
  const canWriteRef = useRef(canWrite); canWriteRef.current = canWrite;
  const revision = useRef("new");
  const objectUrls = useRef<string[]>([]);
  const ownerRef=useRef(isOwner); ownerRef.current=isOwner;
  const versionRef=useRef(0);
  const bridgeEpoch=useRef(0);
  const visibleRevision=useRef(0);
  const nativeReqId=useRef(0);
  const nativeReqs=useRef(new Map<number,PendingReq>());
  const wbStateRef=useRef<WbState>({wbReady:false,wbRevision:0});
  const modeRef=useRef<McpMode>("none");
  const aiCopyRef=useRef(false);
  const copyBytesRef=useRef<Uint8Array|null>(null);
  const busyRef=useRef(false);
  const syncBusyRef=useRef(false);
  const transitioning=useRef(true);
  const [initial, setInitial] = useState<Initial | null>(null);
  const [version, setVersion] = useState(0);
  const [wbState,setWbState]=useState<WbState>({wbReady:false,wbRevision:0});
  const [aiCopy,setAiCopy]=useState(false);
  const [ready, setReady] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  busyRef.current=busy;
  const [syncBusy,setSyncBusy]=useState(false);
  const [detached,setDetached]=useState(false);
  const [status, setStatus] = useState("보드에 저장한 화이트보드를 불러오는 중…");
  const [download, setDownload] = useState<{ url: string; name: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [loadError, setLoadError] = useState(false);
  const dirtyRef = useRef(false); dirtyRef.current = dirty;
  const unsavedRef = useRef(false);
  const collabRef=useRef<NativeWhiteboardCollab|null>(null);
  if(!collabRef.current)collabRef.current=new NativeWhiteboardCollab(apiPath,{
    status:setStatus,dirty:v=>{unsavedRef.current=v;setDirty(v);},busy:v=>{syncBusyRef.current=v;setSyncBusy(v);},canWrite:()=>canWriteRef.current&&!aiCopyRef.current
  });
  const collab=collabRef.current;
  useEffect(()=>{if(!canWrite)collab.permissionLost();},[canWrite,collab]);

  function rejectPending() {
    for(const req of nativeReqs.current.values()){clearTimeout(req.timer);req.reject();}
    nativeReqs.current.clear();
  }
  function invalidateBridge(){
    transitioning.current=true;
    visibleRevision.current++;
    wbStateRef.current={wbReady:false,wbRevision:0};
    rejectPending();
    setWbState(wbStateRef.current);
  }
  function reset(doc: Initial, isLocal = false, aiLocal = false) {
    invalidateBridge();bridgeEpoch.current++;
    aiCopyRef.current=aiLocal;setAiCopy(aiLocal);copyBytesRef.current=null;
    modeRef.current=ownerRef.current?(aiLocal?"local":isLocal?"none":"read"):"none";
    unsavedRef.current = isLocal;setDetached(isLocal);
    collab.reset(!isLocal,revision.current,doc.kind==="whiteboard"?doc.bytes:undefined);
    port.current?.close(); port.current = null; active.current = null;
    setReady(false); setDirty(isLocal); setBusy(false); setInitial(doc); versionRef.current++;setVersion(versionRef.current);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus("편집기가 준비되지 않았습니다. 보드 다시 열기를 시도하세요."), 20000);
  }
  async function reload() {
    invalidateBridge();setReady(false); setLoadError(false); setStatus("화이트보드 불러오는 중…");
    try {
      const res = await fetch(apiPath, { credentials: "include", cache: "no-store" });
      if (res.status === 204) { revision.current = "new"; reset({ok:true,kind:"new"}); return; }
      if (!res.ok) throw new Error(((await res.json().catch(()=>({}))) as {error?:string}).error || `불러오기 실패 (${res.status})`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const rev = res.headers.get("x-whiteboard-revision");
      if (!rev || !isWhiteboardArchiveShape(bytes)) throw new Error("저장된 파일이 유효하지 않습니다.");
      revision.current=rev; reset({ok:true,kind:"whiteboard",filePath:"board.whiteboard",bytes});
    } catch(e) { setLoadError(true); setInitial(null); setStatus(String(e instanceof Error ? e.message : e)); }
  }
  useEffect(() => { void reload(); return () => {invalidateBridge();port.current?.close(); clearTimeout(timer.current); collab.dispose(); for(const u of objectUrls.current) URL.revokeObjectURL(u);}; }, [slug]);
  useEffect(() => {
    const listener = (event: BeforeUnloadEvent) => { if(dirtyRef.current) event.preventDefault(); };
    window.addEventListener("beforeunload",listener); return()=>window.removeEventListener("beforeunload",listener);
  }, []);
  useEffect(()=>{
    const changed=(e:Event)=>{
      const rev=(e as CustomEvent<string>).detail;
      // Invalidate shared read approvals the instant a peer revision arrives,
      // before the new native snapshot has finished rebasing.
      if(collab.active&&rev!==collab.revision)visibleRevision.current++;
      collab.signal(rev);
    };
    const focus=()=>collab.signal();
    window.addEventListener("tboard-whiteboard-changed",changed);
    window.addEventListener("focus",focus);window.addEventListener("online",focus);
    // Limited reconciliation safety net for missed WebSocket notifications/reconnect.
    const t=setInterval(()=>{if(document.visibilityState==="visible")collab.signal();},20000);
    return()=>{clearInterval(t);window.removeEventListener("tboard-whiteboard-changed",changed);window.removeEventListener("focus",focus);window.removeEventListener("online",focus);};
  },[collab]);
  function discard() {return !dirty || window.confirm("보드에 저장하지 않은 편집을 닫을까요?");}
  function stage(blob: Blob, name: string) {
    for(const previous of objectUrls.current) URL.revokeObjectURL(previous); objectUrls.current=[];
    const url=URL.createObjectURL(blob); objectUrls.current.push(url); setDownload({url,name});
  }
  function currentMcp(model:WbModel, strict=true) {
    return ownerRef.current && model.docVersion===versionRef.current && model.mode===modeRef.current &&
      !transitioning.current && wbStateRef.current.wbReady && !busyRef.current && (!strict||!syncBusyRef.current) &&
      (model.mode==="read" ? (!strict||collab.currentForRead) : model.mode==="local" && aiCopyRef.current && !collab.active);
  }
  function requestNative(payload:Record<string,unknown>):Promise<unknown>{
    const p=port.current,epoch=bridgeEpoch.current;
    if(!p)return Promise.reject(Error("화이트보드 연결 없음"));
    const id=++nativeReqId.current;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{nativeReqs.current.delete(id);reject(Error("화이트보드 응답 시간 초과"));},8000);
      nativeReqs.current.set(id,{resolve,reject:()=>reject(Error("화이트보드 요청 거부")),timer});
      p.postMessage({type:"wb-mcp",id,epoch,...payload});
    });
  }
  const prepareWbMcp:StructuredPreparation<WbModel>=async(model,command)=>{
    const reading=command.op==="element.list";
    const writing=command.op==="element.add"||command.op==="element.update_text";
    if(!currentMcp(model)||(!reading&&!writing)||writing&&(model.mode!=="local"||collab.active||!aiCopyRef.current))throw Error("공유 보드는 읽기만 가능합니다. AI 사본을 먼저 만드세요.");
    const rev=visibleRevision.current;
    const prepared=await requestNative({kind:"prepare",command}) as {token?:unknown;label?:unknown;reads?:unknown;preview?:unknown};
    if(!currentMcp(model)||visibleRevision.current!==rev||typeof prepared.token!=="string"||typeof prepared.label!=="string"||prepared.reads!==reading||!prepared.preview||typeof prepared.preview!=="object")throw Error("화이트보드가 바뀌었습니다.");
    const {token,label,preview}=prepared;
    return {label:reading?"공유/사본 화이트보드 요소 읽기 (승인한 범위만)":label+" · AI 개인 사본",reads:reading,preview,
      apply:async()=>{
        if(!currentMcp(model)||visibleRevision.current!==rev||(writing&&(model.mode!=="local"||collab.active||!aiCopyRef.current)))throw Error("문서가 바뀌었습니다.");
        return await requestNative({kind:"apply",token}) as object;
      }};
  };

  function connect() {
    if(!initial || !frame.current?.contentWindow)return;
    rejectPending();
    transitioning.current=false;
    port.current?.close();
    const ch = new MessageChannel(); const thisPort=ch.port1; port.current=thisPort;
    collab.attach(thisPort);
    thisPort.onmessage=async ({data:m})=>{
      if(port.current!==thisPort||typeof m!=="object"||!m)return;
      if(collab.receive(m))return;
      if(m.type==="state"&&typeof m.dirty==="boolean"){
        setReady(true); if(m.dirty)unsavedRef.current=true; setDirty(unsavedRef.current); clearTimeout(timer.current); setStatus(s=>s.includes("불러오는")||s.includes("불러오")?"편집기 준비 완료":s);
        if(typeof m.wbRevision==="number"){
          if(m.wbRevision!==wbStateRef.current.wbRevision || (m.wbReady===true)!==wbStateRef.current.wbReady)visibleRevision.current++;
          wbStateRef.current={wbReady:m.wbReady===true,wbRevision:m.wbRevision};setWbState(wbStateRef.current);
        }
      } else if(m.type==="wb-mcp-result"&&Number.isSafeInteger(m.id)){
        const req=nativeReqs.current.get(m.id);if(!req)return;
        clearTimeout(req.timer);nativeReqs.current.delete(m.id);
        if(m.ok===true)req.resolve(m.value);else req.reject();
      } else if(m.type==="status"&&typeof m.message==="string") setStatus(m.message.slice(0,250));
      else if(m.type==="save-bytes"&&m.id===active.current?.id){
        const action=active.current!;
        try{
          const bytes=m.bytes;
          if(!(bytes instanceof Uint8Array)||!isWhiteboardArchiveShape(bytes))throw new Error("유효한 .whiteboard 파일이 아닙니다 (8MB 제한).");
          if(action.mode==="shared"){
            if(!canWriteRef.current||aiCopyRef.current)throw new Error("보드 저장 권한이 없습니다.");
            const res=await fetch(apiPath,{method:"PUT",credentials:"include",headers:{"content-type":WHITEBOARD_MIME,"x-whiteboard-revision":revision.current},body:bytes as Uint8Array<ArrayBuffer>});
            const data=await res.json().catch(()=>({})) as {error?:string;revision?:string};
            if(!res.ok||typeof data.revision!=="string") throw new Error(data.error||"보드 저장 실패");
            revision.current=data.revision; unsavedRef.current=false; setDirty(false);
            void reload();
            setStatus("이 보드에 저장했습니다. 다른 참여자는 다시 열면 새 버전을 볼 수 있습니다.");
          } else if(action.mode==="ai-copy"){
            if(!ownerRef.current||aiCopyRef.current)throw new Error("개인 사본 생성 권한 없음");
            copyBytesRef.current=bytes;
          } else {
            stage(new Blob([bytes as Uint8Array<ArrayBuffer>],{type:WHITEBOARD_MIME}),"board.whiteboard");
            setStatus("사본을 준비했습니다. 아래 파일 받기를 눌러 주세요. 보드에는 저장되지 않았습니다.");
          }
          thisPort.postMessage({type:"save-result",id:action.id,ok:true});
        } catch(e){const error=e instanceof Error?e.message:String(e);setStatus(error);thisPort.postMessage({type:"save-result",id:action.id,ok:false,error});}
      } else if(m.type==="save-finished"&&m.id===active.current?.id){
        const wasCopy=active.current?.mode==="ai-copy",bytes=copyBytesRef.current;
        active.current=null;copyBytesRef.current=null;busyRef.current=false;setBusy(false);
        if(wasCopy&&m.ok===true&&bytes){reset({ok:true,kind:"whiteboard",filePath:"ai-copy.whiteboard",bytes},true,true);setStatus("AI 개인 사본을 열었습니다. 이 사본의 수정은 공동 보드에 반영되지 않습니다.");}
        else if(wasCopy){transitioning.current=false;setStatus("AI 개인 사본 생성 실패. 공동 보드는 그대로입니다.");}
      }
      else if(m.type==="export-images"&&["png","svg"].includes(m.format)&&Array.isArray(m.pages)){
        try {
          const zip=new JSZip(); let total=0; const entries=m.pages;
          if(!entries.length||entries.length>100)throw new Error("내보내기 페이지 제한");
          for(const p of entries){
            if(!Number.isInteger(p.number)||p.number<1||!(p.bytes instanceof Uint8Array)||(total+=p.bytes.length)>32*1024*1024)throw new Error("내보내기 제한");
            zip.file(`page-${p.number}.${m.format}`,p.bytes);
          }
          // SVG is packaged for explicit download only; never render untrusted markup in TBoard's origin.
          if(entries.length===1&&m.format==="png")stage(new Blob([entries[0].bytes],{type:"image/png"}),"whiteboard.png");
          else stage(await zip.generateAsync({type:"blob"}),"whiteboard-"+m.format+".zip");
          setStatus("이미지 내보내기 준비 완료. 파일 받기를 눌러 주세요.");
        } catch(e){setStatus(e instanceof Error?e.message:String(e));}
      }
    };
    frame.current.contentWindow.postMessage({type:"tboard-whiteboard-connect",initial,mcpMode:modeRef.current,mcpEpoch:bridgeEpoch.current,...(collab.active?{sharedId:"board-"+slug}: {})},"*",[ch.port2]);
  }
  function save(mode: Action["mode"]){
    if(!ready||busy||!port.current||(mode==="shared"&&(!canWriteRef.current||aiCopyRef.current)))return;
    if(mode==="ai-copy"){
      if(!ownerRef.current||aiCopyRef.current||syncBusyRef.current||collab.active&&(!collab.currentForRead||unsavedRef.current))return;
      if(!window.confirm("현재 화이트보드를 별도의 AI 편집용 개인 사본으로 만듭니다. AI 편집은 공동 보드에 반영하거나 저장할 수 없으며, 사본 다운로드로만 보관합니다. 계속할까요?"))return;
      visibleRevision.current++;
      rejectPending();
    }
    if(mode==="shared"&&collab.active){collab.flush();return;}
    if(mode==="shared"&&detached&&revision.current!=="new"){setStatus("기존 공유 보드를 덮어쓰지 않습니다. 사본 다운로드를 이용하세요.");return;}
    const action={id:crypto.randomUUID(),mode}; active.current=action;busyRef.current=true;setBusy(true);setStatus("파일을 만드는 중…");port.current.postMessage({type:"save",...action});
  }
  return createPortal(<div className="native-wb-overlay" role="dialog" aria-modal="true" aria-label="보드 화이트보드">
    <header className="native-wb-top">
      <button type="button" disabled={busy||syncBusy} onClick={()=>{if(discard()){invalidateBridge();onClose();}}}>← 보드로 돌아가기</button>
      <strong>화이트보드 · {title}</strong>
      {onShare&&<button type="button" disabled={busy||syncBusy} onClick={()=>{if(discard()){invalidateBridge();onShare();}}}>공유 링크 설정</button>}
      <span className="native-wb-spacer"/>
      <button type="button" disabled={busy||syncBusy||!initial} onClick={()=>{if(discard())reset({ok:true,kind:"new"},true);}}>새 화이트보드</button>
      <label className="native-wb-file">파일 열기<input type="file" accept=".whiteboard" disabled={busy||syncBusy||!initial} onChange={async e=>{const f=e.target.files?.[0];e.target.value="";if(!f||!discard())return;if(f.size>WHITEBOARD_MAX_BYTES){setStatus("화이트보드 파일은 8MB까지 열 수 있습니다.");return;}const fileVersion=versionRef.current;const bytes=new Uint8Array(await f.arrayBuffer());if(fileVersion!==versionRef.current)return;if(!isWhiteboardArchiveShape(bytes)){setStatus("유효한 .whiteboard 파일이 아닙니다 (8MB 제한).");return;}reset({ok:true,kind:"whiteboard",filePath:f.name,bytes},true);}}/></label>
      <button type="button" disabled={!ready||busy} onClick={()=>save("copy")}>사본 다운로드</button>
      {isOwner&&!aiCopy&&<button type="button" disabled={!ready||busy||syncBusy||(!detached&&dirty)} onClick={()=>save("ai-copy")}>AI 사본 편집</button>}
      {canWrite&&!aiCopy&&<button type="button" disabled={!ready||busy||syncBusy||(detached&&revision.current!=="new")} className="native-wb-save" onClick={()=>save("shared")}>이 보드에 저장</button>}
      {isOwner&&version>0&&ready&&wbState.wbReady&&modeRef.current!=="none"&&
        <StructuredMcpPanel key={version} format="whiteboard" model={{docVersion:version,mode:modeRef.current}}
          disabled={busy||syncBusy||(!aiCopy&&!collab.currentForRead)} prepare={prepareWbMcp} onEdit={()=>{unsavedRef.current=true;setDirty(true);}}
          revision={()=>versionRef.current===version?visibleRevision.current:-1}
          available={()=>currentMcp({docVersion:version,mode:aiCopy?"local":"read"},false)}/>}
    </header>
    <div className="native-wb-status" role="status">
      <span>{status}</span>{dirty&&<span> · 편집 내용 있음</span>}
      {download&&<a href={download.url} download={download.name}>파일 받기</a>}
      <button type="button" disabled={busy||syncBusy} onClick={()=>{if(discard())void reload();}}>보드 다시 열기</button>
      {!canWrite&&<span>보기 권한: 편집은 개인 사본에만 반영됩니다.</span>}
    </div>
    <div className="native-wb-note">{aiCopy?"AI 개인 사본 편집 중 · 공동 보드 저장 불가 · 사본 다운로드로 보관":isOwner?"공동편집 · AI 연결은 읽기 전용 · AI 편집은 별도 사본에서만":"공동편집 · 소유자만 AI 연결 가능"} · 이음오피스 원본 편집기 · 8MB · PDF/인쇄 미지원</div>
    {initial?<iframe key={version} ref={frame} src="/office-official-whiteboard/index.html" title="이음오피스 화이트보드 편집기" sandbox="allow-scripts allow-modals" onLoad={connect}/>:<div className="native-wb-loading">{loadError?"화이트보드를 열 수 없습니다.":"불러오는 중…"}</div>}
  </div>,document.body);
}
